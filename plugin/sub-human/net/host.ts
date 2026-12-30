// The host's side of every link (ARCHITECTURE §8, R29a, R30, R31, R37, R40), in the daemon: one loopback listener for
// every room hosted here, reached by tailscaled (Funnel or Serve: a PROXY v2 header, then a WebSocket) or by a joiner's
// `ssh -W` (Noise's frames as they are); iroh's connections come straight to accept(). A connection is capped per
// source (the PROXY header's, counted as soon as it parses, or iroh's) and in all, and the handshake's third message must carry a known link key for its room or an open invite's
// MAC before a card is shown or a record touched. Another machine dialling a line already pending or used refuses both
// dials and alerts the host. A name in the room from another machine is let in as NAME2 (the first free), and the
// host's hello tells the joiner the name it got; a removed machine with a new invite is told so. Once a link is up,
// each write's `from` must be the link's member, the host's own kinds are refused (Rooms), and every write and
// subscribe is rate-limited per link.
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import type { Duplex } from 'node:stream';
import * as v from '../vendor/valibot.mjs';
import type { Ask, Pathway, RoomRequest } from '../core/api.js';
import { PATHWAYS, decodeRequest } from '../core/api.js';
import type { LogLine, RoomState } from '../core/entries.js';
import type { ByeReason, Hello, Message, ToLink } from '../core/protocol.js';
import { decodeToHost, encode, hello, negotiate, skewLine } from '../core/protocol.js';
import { parseJson } from '../core/schema.js';
import type { Result } from '../core/result.js';
import { err, ok } from '../core/result.js';
import { writeAtomic } from '../store/atomic.js';
import type { Channel, KeyPair } from './channel.js';
import { HANDSHAKE_MS, accept } from './channel.js';
import type { Rooms } from './daemon/rooms.js';
import type { InviteRecord } from './invite.js';
import { cardOf, mint, mintShort, verify } from './invite.js';
import { nameFrom } from '../core/join.js';
import { LIMITS, isMember } from '../core/entries.js';
import type { Rated, Window } from '../core/host-rules.js';
import { ADMIT_MS, DOORS_MAX, EXPIRED_KEPT_MS, GONE_MS, INVITE_TTL_MS, RATES, allow, fits, isLoopback, perNet, silent } from '../core/host-rules.js';
import { parseProxy } from './proxy-v2.js';
import { INVITES, isPublished } from './pathways/strategies.js';
import { acceptWs } from './pathways/tailscale.js';

/** A machine let into a room: its link key, the member it writes as, the invite it came in on. */
interface LinkRecord { key: string; code: string; name: string; machine: string; invite: string; kicked: boolean }
/** The listener's port and the forwards publishing it are kept, so a restart serves the lines and links out there. */
export type Published = Exclude<Pathway, 'ssh'>;
interface State { invites: InviteRecord[]; links: LinkRecord[]; port: number; forwards: Published[] }
/**
 * A forward that publishes this host: Funnel's or Serve's https origin for the listener (net/pathways/tailscale.ts),
 * or the iroh endpoint's id (net/pathways/iroh.ts); and how to take it down.
 */
export interface Forward {
  readonly origin: string; off(): Promise<void>;
  /** iroh's: answers a short line's door, showing `card` (net/invite.ts). An invite this way is a short line. */
  door?(key: Buffer, card: Buffer): Promise<Result<{ close(): Promise<void> }>>;
}
export type Expose = (mode: Published, port: number) => Promise<Result<Forward>>;

export interface HostOptions {
  readonly home: string;
  readonly rooms: Rooms;
  readonly key: KeyPair;
  readonly machine: string;
  readonly now: () => number;
  /** The listener's loopback port; 0 picks one. */
  readonly port: number;
  /** How a joiner's ssh reaches this machine (SUB_HUMAN_SSH_ADDR): [user@]host[:port]. */
  readonly sshAddr: string;
  readonly expose: Expose;
  /** Holds off sleep while a link is live (R28); answers the release. */
  readonly awake: () => () => void;
  readonly rates?: Partial<Record<Rated, number>>;
  /** How long a card waits for an answer, a forward for its next try, and a silent machine to be away: ADMIT_MS, REPUBLISH_MS and GONE_MS unless a test says. */
  readonly admitMs?: number; readonly republishMs?: number; readonly goneMs?: number;
}

const short = v.pipe(v.string(), v.maxLength(256));
/** Message 3's payload: who dials, for which room, and the invite's MAC when it is a first dial. */
const payload = v.object({
  code: short,
  // a member name by the entry rule; a machine in hostname characters only (both are shown on the host's card)
  name: v.pipe(v.string(), v.maxLength(LIMITS.name), v.check(n => nameFrom(n) === n)),
  machine: v.pipe(v.string(), v.regex(/^[A-Za-z0-9.-]{1,64}$/)),
  mac: v.exactOptional(short),
  // what the joiner can take: 'named', a name other than its own, which the host's hello gives
  caps: v.exactOptional(v.array(short)),
  // the protocol it speaks, as its hello will say, so a skew is found before the card (R33); none from 1.0.12 or older
  version: v.exactOptional(v.number()),
  min: v.exactOptional(v.number()),
});
type Payload = v.InferOutput<typeof payload>;
const stateSchema = v.object({
  invites: v.array(v.object({ id: v.string(), code: v.string(), name: v.string(), macKey: v.string(), expiresAt: v.number(), state: v.picklist(['open', 'pending', 'used', 'dead']), door: v.exactOptional(v.string()) })),
  links: v.array(v.object({ key: v.string(), code: v.string(), name: v.string(), machine: v.string(), invite: v.string(), kicked: v.boolean() })),
  port: v.number(),
  forwards: v.array(v.picklist(PATHWAYS.filter(isPublished))),
});

interface Live {
  readonly ch: Channel; readonly link: LinkRecord; out: Promise<void>; stop?: () => void; closing?: true; releasing?: boolean;
  readonly used: Map<Rated, Window>;
}
/** How long a link told bye has to close before the host closes it, so the bye is read first. */
const BYE_MS = 1000;
/** How long a link has to say whether a session of its member took a message. */
const RELAY_MS = 10_000;
/** Told to whoever proves an expired line; the joiner's session puts "You did not join CODE:" before it. */
/** How long until a kept forward that didn't come up at the start is tried again: doubling, to ten minutes. */
const REPUBLISH_MS = 30_000, REPUBLISH_MAX_MS = 600_000;
const EXPIRED = 'this invite has expired. Ask for a new one';
const UNANSWERED = 'the host didn\'t answer. Type the same line again later';
type Outgoing = ToLink | (() => Promise<ToLink | null>);
/** An ask shown to the host's sessions. A joiner's carries its invite and key, and the dial now waiting on it (gen). */
interface Waiting {
  ask: Ask; readonly shown: Set<string>; answer?: (yes: boolean | null) => void; // null: nobody answered
  readonly invite?: string; readonly key?: string; gen: number; decided?: Promise<boolean | null>;
}
/** The name for `n`'s kth (from 2) machine: a member name still (core/join.ts nameFrom), never a session's NAME-N title. */
const suffixed = (n: string, k: number): string => `${n.slice(0, 32 - String(k).length)}${k}`;

const idOf = (l: LinkRecord): string => `${l.code}/${l.key}`;

export class Host {
  private readonly o: HostOptions;
  private s: State = { invites: [], links: [], port: 0, forwards: [] };
  private saving: Promise<void> = Promise.resolve();
  private server: net.Server | null = null;
  private readonly sources = new Map<string, number>();
  private total = 0;
  private readonly socks = new Set<net.Socket>();
  private readonly live = new Set<Live>();
  /** When each machine let in was last heard (core/host-rules.ts silent), by `code/key`. */
  private readonly heard = new Map<string, number>();
  private sweeping: NodeJS.Timeout | undefined;
  /** Messages sent to links, waiting on their answer (ack: a session there took it). */
  private readonly answered = new Map<string, (took: boolean) => void>();
  private readonly waiting = new Map<string, Waiting>();
  /** The invites whose Let in is being written: uninvite refuses them. */
  private readonly admitting = new Set<string>();
  /** The names being written into an admit, `code/name` → the machine: no other dial is given them meanwhile. */
  private readonly claimed = new Map<string, string>();
  private readonly forwards = new Map<string, Forward>();
  /** The short lines' doors open now, by invite. */
  private readonly doors = new Map<string, { close(): Promise<void> }>();
  private opening: Promise<Result<null>> = Promise.resolve(ok(null));
  private rising: Promise<Result<Forward>> = Promise.resolve(err('nothing yet'));
  /** The skews this host's person was told of, so a machine that keeps dialling is one line. */
  private readonly skews = new Set<string>();
  private release: (() => void) | null = null;

  constructor(o: HostOptions) { this.o = o; }
  private get file(): string { return `${this.o.home}/host.json`; }

  async start(): Promise<void> {
    const r = parseJson(stateSchema, await fs.readFile(this.file, 'utf8').catch(() => ''));
    // a line pending when this machine stopped was never answered: it works again
    if (r.ok) this.s = { ...r.value, invites: r.value.invites.map(i => (i.state === 'pending' ? { ...i, state: 'open' } : i)) };
    // a forward kept for a line that expired while this machine was off comes back too: whoever types the line is told
    // it expired, and stop() takes the forward down (a Funnel left up would outlive sub-human)
    const gone = this.o.goneMs ?? GONE_MS;
    let swept = this.o.now();
    this.sweeping = setInterval(() => {
      const late = this.o.now() - swept;
      swept += late;
      if (late < 0 || late > gone / 2) this.heard.clear(); // this machine slept, and nobody could be heard meanwhile
      this.sweep(swept, gone);
    }, gone / 18).unref();
    if (this.wanted() || this.s.forwards.length) await this.republish(await this.listen(), this.o.republishMs ?? REPUBLISH_MS);
  }
  /** Marks away each machine that has gone silent, asleep or off the network (R15b); a link of its still open is closed, so it dials again when it's back. */
  private sweep(now: number, gone: number): void {
    const links = new Map(this.s.links.filter(l => !l.kicked && this.o.rooms.present(l.code)).map(l => [idOf(l), l]));
    for (const [id, at] of silent(this.heard, links.keys(), now, gone)) {
      const link = links.get(id);
      for (const l of this.live) if (idOf(l.link) === id) l.ch.close();
      if (link) void this.o.rooms.gone(link, at).catch(() => undefined);
    }
  }

  /** Brings the kept forwards up; one that doesn't come up (no network yet, iroh being fetched) is tried again. */
  private async republish(port: number, ms: number): Promise<void> {
    for (const mode of this.s.forwards) await this.publish(mode, port);
    if (this.s.forwards.every(m => this.forwards.has(m)) && (await this.answerDoors()).ok) return;
    setTimeout(() => { if (this.server) void this.republish(port, Math.min(ms * 2, REPUBLISH_MAX_MS)); }, ms).unref();
  }
  /** The forward for `mode`, brought up if it isn't and kept for the next start: one at a time, so an invite and a retry never make two of one. */
  private publish(mode: Published, port: number): Promise<Result<Forward>> {
    const up = async (): Promise<Result<Forward>> => {
      const had = this.forwards.get(mode), f = had ? ok(had) : await this.o.expose(mode, port);
      if (f.ok) this.forwards.set(mode, f.value);
      if (f.ok && !this.s.forwards.includes(mode)) await this.save(s => ({ ...s, forwards: [...s.forwards, mode] }));
      return f;
    };
    this.rising = this.rising.then(up, up);
    return this.rising;
  }

  /**
   * Opens the door of each short line on record, the used and expired ones too, so whoever types one is told what
   * became of it, and closes the rest. One at a time, and the first that doesn't open is the answer.
   */
  private answerDoors(): Promise<Result<null>> {
    const go = async (): Promise<Result<null>> => {
      const f = this.forwards.get('iroh');
      if (!f?.door) return ok(null);
      const want = new Map(this.s.invites.flatMap(i => (i.door === undefined ? [] : [[i.id, i.door] as const])).slice(-DOORS_MAX));
      for (const [id, d] of this.doors) if (!want.has(id)) { this.doors.delete(id); await d.close().catch(() => undefined); }
      for (const [id, key] of want) {
        const d = this.doors.has(id) ? null : await f.door(Buffer.from(key, 'base64url'), cardOf(this.o.key.pub, f.origin));
        if (d && !d.ok) return d;
        if (d) this.doors.set(id, d.value);
      }
      return ok(null);
    };
    this.opening = this.opening.then(go, go);
    return this.opening;
  }

  /** Whether anyone may still come in: a link not kicked, or a line not yet used. */
  private wanted(): boolean {
    const now = this.o.now();
    return this.s.links.some(l => !l.kicked) || this.s.invites.some(i => i.state === 'open' && now < i.expiresAt);
  }

  /** Links are told the host is away; the forwards stay up while anyone may come back through them. */
  async stop(): Promise<void> {
    for (const l of this.live) this.bye(l, 'host_away');
    for (const w of this.waiting.values()) w.answer?.(null);
    await Promise.all([...this.live].map(l => l.out));
    if (!this.wanted() && this.s.forwards.length) {
      await Promise.all([...this.forwards.values()].map(f => f.off().catch(() => undefined)));
      await this.save(s => ({ ...s, forwards: s.forwards.filter(m => !this.forwards.has(m)) })); // one never up is still to take down
    }
    this.forwards.clear();
    this.doors.clear(); // closed with their endpoint (net/daemon/net.ts stop)
    clearInterval(this.sweeping);
    const s = this.server;
    this.server = null;
    for (const sock of this.socks) sock.destroy(); // what never got in, or is still saying bye
    if (s) await new Promise(res => { s.close(res); });
    await this.saving;
  }

  /** The listener's port, started if it isn't. */
  async listen(): Promise<number> {
    if (!this.server) {
      const s = net.createServer(sock => { this.sniff(sock); });
      const bind = (port: number): Promise<void> => new Promise((res, rej) => { s.once('error', rej).listen(port, '127.0.0.1', () => { res(); }); });
      await bind(this.o.port || this.s.port).catch(() => bind(0)); // the port kept, unless something else took it
      this.server = s;
    }
    const a = this.server.address();
    const port = a !== null && typeof a === 'object' ? a.port : 0;
    if (port !== this.s.port) await this.save(st => ({ ...st, port }));
    return port;
  }

  /** One line for NAME by the chosen pathway, recorded in the room (never its secret). */
  async invite(req: { code: string; from: string; name: string; via: Pathway }): Promise<Result<{ line: string; id: string; expires: number }>> {
    const st = await this.o.rooms.state(req.code);
    if (!st.ok) return st;
    if (!isMember(st.value, req.from)) return err(`${req.from} is not in ${req.code}`);
    if (st.value.members.some(m => m.name === req.name && m.kicked)) return err(`${req.name} was removed from ${req.code}`);
    const port = await this.listen();
    const up = isPublished(req.via) ? await this.publish(req.via, port) : ok({ origin: this.o.sshAddr });
    if (!up.ok) return up;
    const via = INVITES[req.via].address(up.value.origin, port);
    if (!via.ok) return via;
    const now = this.o.now();
    const as = { code: req.code, name: req.name, hostKey: this.o.key.pub, now, ttlMs: INVITE_TTL_MS };
    const { line, record } = via.value.kind === 'iroh' ? await mintShort({ ...as, id: via.value.id }) : mint({ ...as, via: via.value });
    await this.save(s => ({ ...s, invites: [...s.invites.filter(i => now < i.expiresAt + (i.state === 'open' ? EXPIRED_KEPT_MS : 0) && i.state !== 'dead'), record] }));
    const open = await this.answerDoors();
    if (!open.ok) { await this.setInvite(record.id, 'dead'); return open; }
    const w = await this.o.rooms.write(req.code, [{ kind: 'invite', invite: record.id, name: req.name, expires: record.expiresAt, from: req.from, by: 'person' }]);
    return w.ok ? ok({ line, id: record.id, expires: record.expiresAt }) : w;
  }

  /** A line taken back before it was used: it lets nobody in, and a dial waiting on it is refused. */
  async uninvite(req: { code: string; from: string; id: string }): Promise<Result<null>> {
    const st = await this.o.rooms.state(req.code);
    if (!st.ok) return st;
    if (!isMember(st.value, req.from)) return err(`${req.from} is not in ${req.code}; nothing was done`);
    const rec = this.s.invites.find(i => i.id === req.id && i.code === req.code);
    if (!rec || rec.state === 'used') return err('that invite was already used or is gone; nothing was done');
    // Let in was answered and its admit is being written: too late to take the line back
    if (this.admitting.has(rec.id)) return err('someone is being let in with that invite now; nothing was done');
    for (const [id, w] of this.waiting) if (w.invite === rec.id) { this.waiting.delete(id); w.answer?.(false); }
    await this.setInvite(rec.id, 'dead');
    return ok(null);
  }

  /** The asks for a session's rooms it hasn't been shown yet. */
  asks(session: string): Ask[] {
    const rooms = new Set(this.o.rooms.roomsOf(session));
    const out = [...this.waiting.values()].filter(w => rooms.has(w.ask.code) && !w.shown.has(session));
    for (const w of out) w.shown.add(session);
    return out.map(w => w.ask);
  }

  /** A session's answer to an ask of its own room: Let in or Refuse a joiner, or kick whom a leaked line let in. */
  async answer(req: { session: string; code: string; id: string; answer: 'let_in' | 'refuse' | 'kick' }): Promise<Result<null>> {
    const w = this.waiting.get(req.id), from = this.o.rooms.nameIn(req.session, req.code);
    if (!w || w.ask.code !== req.code || from === undefined) return err('that ask was already answered or is gone; nothing was done');
    if (req.answer === 'kick') {
      if (w.ask.kind !== 'leaked') return err('there is nobody to kick for that ask');
      this.waiting.delete(req.id);
      return this.kick({ code: req.code, from, name: w.ask.name });
    }
    if (!w.answer) return err('that ask takes no answer; nothing was done');
    w.answer(req.answer === 'let_in');
    return ok(null);
  }

  async kick(req: { code: string; from: string; name: string }): Promise<Result<null>> {
    const w = await this.o.rooms.write(req.code, [{ kind: 'kick', name: req.name, from: req.from, by: 'person' }]);
    if (!w.ok) return w;
    const out = (c: string, n: string): boolean => c === req.code && n === req.name;
    await this.save(s => ({
      ...s,
      invites: s.invites.map(i => (out(i.code, i.name) ? { ...i, state: 'dead' } : i)),
      links: s.links.map(l => (out(l.code, l.name) ? { ...l, kicked: true } : l)),
    }));
    for (const l of this.live) if (out(l.link.code, l.link.name)) this.bye(l, 'kicked');
    return ok(null);
  }

  /** A message to `to`'s machines over their links; true once a session of theirs on one took it (R6). */
  async relay(code: string, to: string, from: string, text: string): Promise<boolean> {
    const links = [...this.live].filter(l => l.link.code === code && l.link.name === to);
    return (await Promise.all(links.map(l => this.deliver(l, { t: 'message', to, from, text })))).includes(true);
  }
  /** The link keys of a member's machines in a room: what a message held for them is sealed to. */
  keys(code: string, name: string): string[] { return this.s.links.filter(l => l.code === code && l.name === name && !l.kicked).map(l => l.key); }
  /** A line for a member's person over their live links; false when none is up. */
  tell(code: string, name: string, text: string): boolean {
    const links = [...this.live].filter(l => l.link.code === code && l.link.name === name);
    for (const l of links) this.send(l, { t: 'told', text });
    return links.length > 0;
  }
  /** Sends a message under a new id; true when the link answers that a session there took it. */
  private deliver(l: Live, m: Omit<Message, 'id'>): Promise<boolean> {
    const id = randomUUID();
    return new Promise(resolve => {
      const t = setTimeout(() => { this.answered.delete(id); resolve(false); }, RELAY_MS);
      t.unref();
      this.answered.set(id, took => { clearTimeout(t); this.answered.delete(id); resolve(took); });
      this.send(l, { ...m, id });
    });
  }
  /** What is held for the link's member, sealed to its key, one by one; each one taken is held no more (R6). */
  private async handOver(l: Live): Promise<void> {
    if (l.releasing) return;
    l.releasing = true;
    const { code, name, key } = l.link;
    try {
      for (const m of await this.o.rooms.heldFor(code, name, key)) {
        if (!(await this.deliver(l, { t: 'message', to: name, from: m.from, text: '', at: m.at, sealed: m.sealed }))) return;
        await this.o.rooms.unhold(code, m.id);
      }
    } finally { l.releasing = false; }
  }

  /** A connection from a pathway: capped per source, then the handshake and admission. */
  accept(stream: Duplex, source: string): void {
    if (this.take(stream, source)) this.handshake(stream);
  }

  /** Counts a connection against its source's cap and the total until it closes; false (and closed) when either is full. */
  private take(stream: Duplex, source: string): boolean {
    const n = this.sources.get(source) ?? 0;
    if (!fits(source, n, this.total)) { stream.destroy(); return false; }
    this.sources.set(source, n + 1);
    this.total++;
    stream.once('close', () => {
      this.total--;
      const k = (this.sources.get(source) ?? 1) - 1;
      if (k) this.sources.set(source, k); else this.sources.delete(source);
    });
    return true;
  }

  private handshake(stream: Duplex): void {
    let link: LinkRecord | string | null = null;
    const admit = async (rk: Buffer, p: Buffer, check: string): Promise<boolean> => { link = await this.admit(rk, p, check); return link !== null; };
    void accept(stream, { s: this.o.key, admit }).then(ch => {
      if (!ch || link === null) return;
      if (typeof link !== 'string') { this.serve(ch, link); return; }
      // a refusal said, then closed once it has been read
      ch.send(Buffer.from(encode({ t: 'refused', id: 'join', reason: link })));
      setTimeout(() => { ch.close(); }, BYE_MS).unref();
    }, () => undefined);
  }

  /** tailscaled's connections open with a PROXY v2 header and then a WebSocket; an ssh -W one with Noise's frames. */
  private sniff(sock: net.Socket): void {
    sock.on('error', () => undefined);
    this.socks.add(sock);
    sock.once('close', () => { this.socks.delete(sock); });
    const quiet = setTimeout(() => { sock.destroy(); }, HANDSHAKE_MS); // a connection that says nothing holds nothing
    let buf = Buffer.alloc(0);
    const first = (chunk: Buffer): void => {
      buf = Buffer.concat([buf, chunk]);
      if (buf[0] === 0x0d) {
        const p = parseProxy(buf);
        if (p.kind === 'more') return;
        clearTimeout(quiet);
        sock.off('data', first);
        // tailscaled names the joiner's own address; a loopback one is a local peer claiming to be the forward
        if (p.kind === 'bad' || isLoopback(p.source)) { sock.destroy(); return; }
        if (this.take(sock, perNet(p.source))) void acceptWs(sock, p.rest).then(d => { if (d) this.handshake(d); else sock.destroy(); });
        return;
      }
      clearTimeout(quiet);
      sock.off('data', first);
      // HTTP with no PROXY header did not come through the forward: refused (R29a)
      if (/^[A-Z]/.test(buf.toString('latin1', 0, 1))) { sock.destroy(); return; }
      sock.unshift(buf);
      this.accept(sock, 'local');
    };
    sock.on('data', first);
  }

  /**
   * The link a dial is admitted as, a refusal to tell it, or null. A dial with neither a known key nor an invite's MAC
   * touches nothing; a known machine with a new invite under another name takes the invite's path, and its card.
   */
  private async admit(rk: Buffer, raw: Buffer, check: string): Promise<LinkRecord | string | null> {
    const r = parseJson(payload, raw.toString('utf8'));
    if (!r.ok) return null;
    const p = r.value, key = rk.toString('base64url');
    const known = this.s.links.find(l => l.key === key && l.code === p.code);
    if (known && !known.kicked && (p.mac === undefined || p.name === known.name)) return known;
    if (p.mac === undefined) return null;
    const proof = Buffer.from(p.mac, 'base64url');
    const judge = (): ReturnType<typeof verify> => verify(proof, this.o.key.pub, rk, this.s.invites, this.o.now());
    const first = judge();
    if (first.kind === 'none' || first.kind === 'dead') return null;
    if (first.kind === 'expired') return EXPIRED;
    if (known?.kicked) return `the host removed this machine from ${p.code}`;
    const st = await this.o.rooms.state(first.record.code);
    // judged again after the wait: another dial of the same line may have made it pending meanwhile
    const verdict = judge();
    if (verdict.kind === 'none' || verdict.kind === 'dead' || verdict.kind === 'expired') return null;
    const rec = verdict.record;
    const mine = [...this.waiting.values()].find(w => w.invite === rec.id);
    // the same machine dialling its pending line again (a retry) takes its own dial's place: no leak
    if (verdict.kind === 'again' && mine?.key === key) {
      // the card is shown again with the new channel's check string, which is the one the joiner now reads out
      mine.ask = { ...mine.ask, check, machine: p.machine };
      mine.shown.clear();
      return this.decide(mine, ++mine.gen, p);
    }
    if (verdict.kind === 'open' && p.version !== undefined) { // the line stays open, for once whoever is behind updated
      const no = this.skew(rec.code, p.name, { ...hello(p.name, p.machine), version: p.version, min: p.min ?? p.version }, 'wasn\'t let in');
      if (no !== null) return `${no}. The same invite works after that, until it expires`;
    }
    const member = st.ok && isMember(st.value, p.name);
    const named = this.named(rec.code, st.ok ? st.value : null, p, key);
    if (named && verdict.kind === 'open' && !p.caps?.includes('named')) return this.older(p);
    const ask = { id: randomUUID(), code: rec.code, name: p.name, expected: rec.name, machine: p.machine, check, member, ...named, ...(p.version === undefined && { older: true as const }) };
    if (verdict.kind === 'again') {
      // a leaked line: the dial waiting on it is refused too; a member it already let in can be kicked from the card
      mine?.answer?.(false);
      const got = this.s.links.find(l => l.invite === rec.id);
      await this.setInvite(rec.id, 'dead');
      this.waiting.set(ask.id, { ask: { ...ask, kind: got ? 'leaked' : 'again', name: got?.name ?? p.name }, shown: new Set(), gen: 0 });
      setTimeout(() => { this.waiting.delete(ask.id); }, ADMIT_MS).unref();
      return null;
    }
    const w: Waiting = { ask: { ...ask, kind: 'admit' }, shown: new Set(), invite: rec.id, key, gen: 0 };
    w.decided = new Promise(res => {
      const t = setTimeout(() => { res(null); }, this.o.admitMs ?? ADMIT_MS);
      w.answer = y => { clearTimeout(t); res(y); };
    });
    // pending and waiting before the save's await, so a dial of the line in the meantime finds both and refuses this one
    this.waiting.set(ask.id, w);
    await this.setInvite(rec.id, 'pending');
    return this.decide(w, 0, p);
  }

  /**
   * The name a dial of `p.name` is let in as when someone else holds it from another machine (a member, another key's
   * link, another dial waiting or being let in): the first free NAME2, NAME3, …, so two people are never one member.
   */
  private named(code: string, st: RoomState | null, p: Payload, key: string): { as: string; holder: string } | null {
    const waits = [...this.waiting.values()].filter(w => w.key !== undefined && w.key !== key && w.ask.code === code && w.ask.kind === 'admit');
    const holders = (n: string): string[] => [
      ...(st?.members ?? []).flatMap(m => (m.name === n && !m.kicked && m.machine !== undefined ? [m.machine] : [])),
      ...this.s.links.filter(l => l.code === code && l.key !== key && !l.kicked && l.name === n).map(l => l.machine),
      ...waits.filter(w => (w.ask.as ?? w.ask.name) === n).map(w => w.ask.machine),
      ...[this.claimed.get(`${code}/${n}`)].filter(m => m !== undefined),
    ];
    const holder = holders(p.name).find(m => m !== p.machine);
    if (holder === undefined) return null;
    let k = 2;
    while (holders(suffixed(p.name, k)).length || st?.members.some(m => m.name === suffixed(p.name, k))) k++;
    return { as: suffixed(p.name, k), holder };
  }
  /** Null when a peer's hello and this host's agree on a version; else the line for the peer, and one for the host's person, once (R33). */
  private skew(code: string, name: string, theirs: Hello, what: string): string | null {
    const a = negotiate(hello('', this.o.machine), theirs);
    if (a.ok) return null;
    const key = `${code}/${name}/${theirs.version}`;
    if (!this.skews.has(key)) this.o.rooms.tell(`${name} ${what} (${code}). ${skewLine(a.update, name)}.`);
    this.skews.add(key);
    return skewLine(a.update === 'me' ? 'them' : 'me', 'the host');
  }
  /** A joiner too old to be told another name is refused, and told why. */
  private older(p: Payload): string {
    return `${p.name} is already in ${p.code} from another machine; update sub-human or join under another name`;
  }

  /** The host's answer for the dial `gen` of a joiner's ask: the link it is let in as, a refusal to tell it, or null. */
  private async decide(w: Waiting, gen: number, p: Payload): Promise<LinkRecord | string | null> {
    const yes = await w.decided;
    const { invite = '', key = '' } = w, code = w.ask.code;
    if (gen !== w.gen) return null; // a later dial of the same machine took this one's place
    if (!yes) {
      // only a Refuse ends the line: a host away from the screen hasn't answered, and the same line works again later
      this.waiting.delete(w.ask.id);
      await this.setInvite(invite, yes === null ? 'open' : 'dead');
      return yes === null ? UNANSWERED : null;
    }
    // the name picked again now (the dial still waiting, so its name counts for every other one meanwhile), and
    // claimed before the next await: two dials let in at once never get the same one
    const st = await this.o.rooms.state(code);
    if (gen !== w.gen) return null;
    this.waiting.delete(w.ask.id);
    const named = this.named(code, st.ok ? st.value : null, p, key);
    if (named && !p.caps?.includes('named')) { await this.setInvite(invite, 'dead'); return this.older(p); }
    const name = named?.as ?? p.name, claim = `${code}/${name}`;
    this.claimed.set(claim, p.machine);
    const admit = { kind: 'admit', invite, name, link: key.slice(0, 16), from: name, by: 'system' } as const;
    // the admit is written first: a link is saved only once the room records it
    this.admitting.add(invite); // until the line is used: an uninvite meanwhile is refused
    try {
      const placed = await this.o.rooms.write(code, [admit]).catch(() => null);
      if (!placed?.ok) { await this.setInvite(invite, 'dead'); return null; }
      const link = { key, code, name, machine: p.machine, invite, kicked: false };
      await this.save(s => ({ ...s, invites: s.invites.map(i => (i.id === invite ? { ...i, state: 'used' } : i)), links: [...s.links.filter(l => l.key !== key || l.code !== code), link] }));
      return link;
    } finally { this.admitting.delete(invite); this.claimed.delete(claim); }
  }

  private serve(ch: Channel, link: LinkRecord): void {
    const l: Live = { ch, link, out: Promise.resolve(), used: new Map() };
    this.live.add(l);
    this.awake();
    let chain = Promise.resolve();
    this.heard.set(idOf(link), this.o.now());
    ch.onMessage(m => { this.heard.set(idOf(link), this.o.now()); chain = chain.then(() => this.on(l, m.toString('utf8'))).catch(() => { ch.close(); }); });
    ch.onClose(() => { l.stop?.(); this.live.delete(l); this.awake(); });
    this.send(l, hello(link.name, this.o.machine)); // the name the joiner was let in as
  }

  private async on(l: Live, text: string): Promise<void> {
    const r = decodeToHost(text);
    if (!r.ok || !r.value || l.closing) return;
    const m = r.value, { code, name, machine } = l.link, rooms = this.o.rooms;
    const refuse = (id: string, reason = `this machine writes as ${name} only`): void => { this.send(l, { t: 'refused', id, reason }); };
    const busy = (id: string): void => { this.send(l, { t: 'refused', id, reason: 'too many writes from this machine; wait a minute', again: true }); };
    const write = async (id: string, req: Result<RoomRequest>, rate?: Rated): Promise<void> => {
      if (!req.ok) return refuse(id, req.error);
      if (rate && !this.allow(l, rate)) return busy(id);
      const a = await rooms.handle(req.value, { machine });
      this.send(l, a.ok ? { t: 'ack', id } : { t: 'refused', id, reason: a.error });
    };
    switch (m.t) {
      case 'hello': if (this.skew(code, name, m, 'can\'t connect') !== null) this.bye(l, 'skew'); return;
      case 'ping': this.send(l, { t: 'pong', n: m.n }); if (!rooms.present(code)) this.bye(l, 'host_away'); return;
      case 'pong': return;
      case 'subscribe': if (this.allow(l, 'subscribe')) return this.subscribe(l, m.after_seq, m.hash); this.bye(l, 'closed'); return;
      case 'append': {
        const draft = m.entry;
        return draft.from === name ? write(draft.id, ok({ op: 'append', code, draft }), 'append') : refuse(draft.id);
      }
      case 'put_doc': {
        const [kind, who] = m.key.split('/');
        const q = decodeRequest({ op: 'put_doc', code, kind, name, doc: m.doc });
        if (who !== name) return refuse(m.id);
        await write(m.id, q.ok && q.value.op === 'put_doc' ? ok(q.value) : err(q.ok ? 'not a document' : q.error), 'put_doc');
        if (kind === 'presence') void this.handOver(l); // a session of theirs, maybe: what is held for them
        return;
      }
      case 'put_blob': return write(m.id, ok({ op: 'put_blob', code, text: m.text }), 'put_blob');
      case 'call': {
        const q = m.req;
        if (q.code !== code || q.from !== name) return refuse(m.id);
        if (!this.allow(l, 'append')) return busy(m.id);
        const a = await rooms.handle(q, { machine, id: m.id }); // the call's id names its entries: sent again, it lands once
        this.send(l, a.ok ? { t: 'answer', id: m.id, value: a.value } : { t: 'refused', id: m.id, reason: a.error });
        return;
      }
      case 'message': {
        const q = decodeRequest({ op: 'message', code, to: m.to, from: name, text: m.text }); // the socket's limits
        const a = !q.ok ? q : q.value.op !== 'message' ? err('not a message')
          : this.allow(l, 'message') ? await rooms.handle(q.value) : err('too many messages from this machine; wait a minute');
        if (m.id !== undefined) this.send(l, !a.ok ? { t: 'refused', id: m.id, reason: a.error } : a.value ? { t: 'answer', id: m.id, value: a.value } : { t: 'ack', id: m.id });
        return;
      }
      case 'ack': case 'refused': this.answered.get(m.id)?.(m.t === 'ack'); return;
    }
  }

  /** The lines after the link's cursor (or the snapshot, then the lines after it), with plan text and documents. */
  private async subscribe(l: Live, seq: number, hash: string): Promise<void> {
    const { code } = l.link;
    if (!this.o.rooms.present(code)) { this.bye(l, 'host_away'); return; }
    l.stop?.();
    const f = await this.o.rooms.follow(code, seq, hash, {
      line: line => { this.lines(l, [line]); },
      doc: (key, doc) => { this.send(l, { t: 'put_doc', id: randomUUID(), key, doc }); },
    });
    if (!f.ok) { this.bye(l, 'closed'); return; }
    l.stop = f.value.stop;
    const { snapshot, lines, docs } = f.value.start;
    if (snapshot) this.send(l, { t: 'snapshot', snapshot }, ...snapshot.state.plans.flatMap(p => p.versions.map(x => this.blob(l, x.hash))));
    const all = [['presence', docs.presence], ['activity', docs.activity], ['focus', docs.focus], ['read', docs.read]] as const;
    for (const [kind, list] of all) for (const d of list) this.send(l, { t: 'put_doc', id: randomUUID(), key: `${kind}/${d.name}`, doc: d });
    this.lines(l, lines);
    void this.handOver(l);
  }

  /** Lines in order, each plan's text before its line. */
  private lines(l: Live, lines: readonly LogLine[]): void {
    this.send(l, ...lines.flatMap(x => (x.entry.kind === 'plan' ? [this.blob(l, x.entry.hash)] : [])), { t: 'lines', lines: [...lines] });
  }
  private blob(l: Live, hash: string): () => Promise<ToLink | null> {
    return async () => {
      const text = await this.o.rooms.blob(l.link.code, hash);
      return text === null ? null : { t: 'put_blob', id: randomUUID(), hash, text };
    };
  }

  /** Sends after everything queued before. */
  private send(l: Live, ...ms: Outgoing[]): void {
    l.out = l.out.then(async () => {
      for (const m of ms) {
        const x = typeof m === 'function' ? await m() : m;
        if (x) l.ch.send(Buffer.from(encode(x)));
      }
    }).catch(() => undefined);
  }
  private bye(l: Live, reason: ByeReason): void {
    if (l.closing) return;
    l.closing = true;
    l.stop?.();
    this.send(l, { t: 'bye', reason });
    l.out = l.out.then(() => { setTimeout(() => { l.ch.close(); }, BYE_MS).unref(); });
  }

  private allow(l: Live, op: Rated): boolean {
    const r = allow(l.used.get(op), this.o.now(), this.o.rates?.[op] ?? RATES[op]);
    l.used.set(op, r.window);
    return r.ok;
  }

  private awake(): void {
    if (this.live.size && !this.release) this.release = this.o.awake();
    else if (!this.live.size && this.release) { this.release(); this.release = null; }
  }

  private setInvite(id: string, st: InviteRecord['state']): Promise<void> {
    return this.save(s => ({ ...s, invites: s.invites.map(i => (i.id === id ? { ...i, state: st } : i)) }));
  }
  private save(f: (s: State) => State): Promise<void> {
    this.s = f(this.s);
    const text = JSON.stringify(this.s);
    this.saving = this.saving.then(() => writeAtomic(this.file, text)).catch(() => undefined);
    return this.saving;
  }
}
