// The joiner's side (ARCHITECTURE §7 "Remote join", §8, R28, R32, R36), in the daemon: one link per room hosted
// elsewhere, each running core/link-engine.ts and doing its effects, and keeping store/mirror-store.ts in step with
// the host (the snapshot and the lines after it; a fork resyncs). Writes, private messages and plan and task requests
// go over it. Appends, task acts and plan answers are kept on disk and go one at a time, in order, under their ids
// (core/outbox.ts), so while it is down they wait, for up to a week; the member's own documents are sent again on
// reconnect, and every other write fails at once. join() proves an invite line and waits for
// the host's Let in; then the room's link starts and stays, across restarts, until the host removes this machine.
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { Duplex } from 'node:stream';
import * as v from '../vendor/valibot.mjs';
import type { Address } from '../core/address.js';
import { addressSchema } from '../core/address.js';
import type { Answers, LinkStatus, Op, RoomRequest } from '../core/api.js';
import { HOST_AWAY as AWAY, KEPT, decodeAppendDraft, readAnswer } from '../core/api.js';
import type { DocKind, RoomState } from '../core/entries.js';
import { DOC_KINDS } from '../core/entries.js';
import type { Clock as FullClock } from '../core/clock.js';
import { REAL_CLOCK } from '../core/clock.js';
import { fold } from '../core/fold.js';
import type { Ended, Keepable, Kept } from '../core/outbox.js';
import { KEEP_MS, endedLine, keepable, retryIn } from '../core/outbox.js';
import type { LinkEffect, LinkEvent, LinkState, Timer, Timings } from '../core/link-engine.js';
import { SKEWED, initial, step } from '../core/link-engine.js';
import type { ToHost } from '../core/protocol.js';
import { MIN_VERSION, VERSION, decodeToLink, encode, hello, negotiate, skewLine } from '../core/protocol.js';
import type { Result } from '../core/result.js';
import { err, ok } from '../core/result.js';
import { decodeDoc, parseJson } from '../core/schema.js';
import { fileKey, linkFile, roomDir } from '../home.js';
import { writeAtomic } from '../store/atomic.js';
import { MirrorStore } from '../store/mirror-store.js';
import { Outbox } from '../store/outbox.js';
import { open } from './seal.js';
import type { Channel, KeyPair } from './channel.js';
import { NoiseError, connect } from './channel.js';
import type { Rooms } from './daemon/rooms.js';
import type { Invite } from './invite.js';
import { mac, parse, parseShort } from './invite.js';
import { NotYet, strategyFor } from './pathways/strategies.js';

/** A kept write as the host takes it: an append, a message, or a call, each under the write's id. */
function sent(k: Kept): ToHost {
  const q = k.req;
  return q.op === 'append' ? { t: 'append', entry: q.draft } : q.op === 'message' ? { t: 'message', id: k.id, to: q.to, from: q.from, text: q.text } : { t: 'call', id: k.id, req: q };
}

/** A pathway's one job: a byte stream to the host the line names. */
export type Dial = (via: Address, code: string) => Promise<Duplex>;
/** The link's part of the clock. */
export type Clock = Pick<FullClock, 'now' | 'after'>;
export const TIMINGS: Timings = { retryMs: 1000, retryMaxMs: 60_000, dialMs: 20_000, pingMs: 25_000, pongMs: 10_000, tickMs: 5000, awakeMs: 60_000 };
/** How long a write waits for the host's ack, and a join for the host's answer (its card waits five minutes). */
const WRITE_MS = 15_000;
const JOIN_MS = 6 * 60_000;
/** The host's answer to one send: `again` when it may land later (no answer, the link down, too many writes). */
type Reply = Result<unknown> & { readonly again?: true };

const linkRecord = v.object({
  code: v.string(), name: v.string(), hostKey: v.string(), stopped: v.exactOptional(v.string()),
  via: addressSchema,
});
type LinkFile = v.InferOutput<typeof linkRecord>;

export interface LinkSetOptions {
  readonly home: string;
  readonly rooms: Rooms;
  readonly key: KeyPair;
  readonly machine: string;
  readonly dial: Dial;
  /** Finds the door of a short line's key (net/invite.ts): a byte stream to it, and the card shown there. */
  readonly knock: (door: Buffer) => Promise<{ stream: Duplex; card: Buffer }>;
  readonly clock?: Clock;
  readonly timings?: Timings;
  /** Each phase a room's link enters. */
  readonly phase?: (code: string, phase: LinkStatus['phase']) => void;
}

export class LinkSet {
  private readonly o: LinkSetOptions;
  private readonly links = new Map<string, Link>();
  private readonly joining = new Map<string, LinkStatus>();
  constructor(o: LinkSetOptions) { this.o = o; }

  async start(): Promise<void> {
    const dir = `${this.o.home}/links`;
    for (const n of await fs.readdir(dir).catch(() => [])) {
      if (!n.endsWith('.json')) continue;
      const r = parseJson(linkRecord, await fs.readFile(`${dir}/${n}`, 'utf8').catch(() => ''));
      // one unreadable file costs its own room's link, never the daemon's start
      if (r.ok) await this.add(r.value);
      else this.o.rooms.note(`sub-human: could not read its record of a room joined elsewhere (${n}: ${r.error}); that room stays closed here`);
    }
  }
  stop(): void { for (const l of this.links.values()) l.close(); }

  hosts(code: string): boolean { return this.links.has(code); }
  forward(code: string, req: RoomRequest): Promise<Result<Answers[Op]>> {
    return this.links.get(code)?.forward(req) ?? Promise.resolve(err(AWAY));
  }
  async state(code: string): Promise<RoomState | null> {
    const m = this.links.get(code)?.mirror;
    const c = m ? await m.catchup() : null;
    return m && c?.ok ? fold(c.value.snapshot, c.value.lines, await m.docs()) : null;
  }
  async forget(code: string): Promise<void> {
    this.links.get(code)?.close();
    this.links.delete(code);
    await fs.rm(linkFile(this.o.home, await fileKey(code)), { force: true });
  }
  /** A join under way, or the last one's end, before the old link's: a new attempt's state replaces a stale reason. */
  status(code: string): LinkStatus | null { return this.joining.get(code) ?? this.links.get(code)?.status ?? null; }
  /** The member name the room's link writes as: the one the host let this machine in as. */
  name(code: string): string | undefined { return this.links.get(code)?.name; }

  /** Proves the line to its host and answers the check string; the host's answer arrives later (status). */
  async join(line: string, name: string): Promise<Result<{ code: string; check: string }>> {
    const read = parseShort(line) ?? parse(line);
    if (!read.ok) return err(`${read.error}; nothing was sent`);
    const { code } = read.value;
    if (this.links.has(code) && this.links.get(code)?.status.phase !== 'stopped') return err(`this machine is already in ${code}`);
    // a room here with no link to it is hosted here: a line naming its code must not turn it into a copy of another's
    const hosted = !this.links.has(code) && await fs.stat(roomDir(this.o.home, await fileKey(code))).then(() => true, () => false);
    if (hosted) return err(`this machine already hosts room ${code}; nothing was sent`);
    let ch: Channel, inv: Invite, stream: Duplex | null = null;
    try {
      if ('open' in read.value) {
        const at = await this.o.knock(await read.value.door());
        stream = at.stream;
        inv = await read.value.open(at.card);
      } else {
        inv = read.value;
        stream = await this.o.dial(inv.via, code);
      }
      const pay = { code, name, machine: this.o.machine, mac: mac(inv, this.o.key.pub).toString('base64url'), caps: ['named'], version: VERSION, min: MIN_VERSION };
      ch = await connect(stream, { s: this.o.key, rs: inv.hostKey, payload: Buffer.from(JSON.stringify(pay)) });
    } catch (e) {
      stream?.destroy();
      // a pathway's own failure first; a handshake nobody completes is someone without the line's key
      const why = stream?.errored ?? e;
      if (why instanceof NoiseError) return err('whoever answered is not the host the line names; nothing was sent. Ask the host for a new invite');
      if (why instanceof NotYet) return err(why.message);
      // a short line with a wrong character leads nowhere, which looks the same as a host that is off
      const copied = 'open' in read.value ? '. Check that the line was copied whole and that the host\'s computer is on' : '';
      return err(`the room's host could not be reached (${why instanceof Error ? why.message : String(why)}); nothing was sent${copied}${strategyFor('via' in read.value ? read.value.via.kind : 'iroh').otherwise ?? ''}`);
    }
    this.joining.set(code, { phase: 'waiting', why: null });
    let over = false;
    const done = async (why: string | null, as = name): Promise<void> => {
      if (over) return;
      over = true;
      cancel();
      ch.close();
      if (why !== null) { this.joining.set(code, { phase: 'stopped', why }); return; }
      const file: LinkFile = { code, name: as, hostKey: inv.hostKey.toString('base64url'), via: inv.via };
      await writeAtomic(linkFile(this.o.home, await fileKey(code)), JSON.stringify(file));
      await this.add(file);
      this.joining.delete(code);
    };
    const refused = 'the host did not let this machine in; ask them for a new invite';
    const cancel = (this.o.clock ?? REAL_CLOCK).after(JOIN_MS, () => { void done(refused); });
    ch.onMessage(b => {
      const m = decodeToLink(b.toString('utf8'));
      if (m.ok && m.value?.t === 'refused') { void done(m.value.reason); return; }
      if (!m.ok || m.value?.t !== 'hello') return;
      const a = negotiate(hello(name, this.o.machine), m.value);
      // the host's hello names who this machine was let in as (an older host's names nobody)
      void done(a.ok ? null : skewLine(a.update, 'the host'), m.value.name || name);
    });
    ch.onClose(() => { void done(refused); });
    return ok({ code, check: ch.check });
  }

  private async add(file: LinkFile): Promise<void> {
    this.links.get(file.code)?.close();
    const link = new Link(this.o, file, roomDir(this.o.home, await fileKey(file.code)));
    this.links.set(file.code, link);
    link.start();
  }
}

class Link {
  readonly mirror: MirrorStore;
  get name(): string { return this.file.name; }
  status: LinkStatus = { phase: 'connecting', why: null };
  private readonly o: LinkSetOptions;
  private readonly file: LinkFile;
  private readonly clock: Clock;
  private state: LinkState;
  private readonly conns = new Map<number, Channel>();
  private readonly timers = new Map<Timer, () => void>();
  private readonly waits = new Map<string, (r: Reply) => void>();
  /** Writes kept for the host, oldest first, and on disk; the first is the one being sent. */
  private kept: Kept[] = [];
  private readonly outbox: Outbox;
  private readonly loaded: Promise<void>;
  /** A caller waiting on its kept write, for up to WRITE_MS; ended without landing and with nobody waiting, it is told. */
  private readonly callers = new Map<string, (r: Result<unknown>) => void>();
  private ended: Ended[] = [];
  private draining = false;
  private tries = 0;
  private retry: (() => void) | null = null;
  private subscribing: number | null = null;
  private chain: Promise<void> = Promise.resolve();
  private pings = 0;
  private ticking: (() => void) | null = null;

  constructor(o: LinkSetOptions, file: LinkFile, dir: string) {
    this.o = o;
    this.file = file;
    this.clock = o.clock ?? REAL_CLOCK;
    this.state = initial(o.timings ?? TIMINGS, this.clock.now(), Math.floor(Math.random() * 2 ** 31));
    this.outbox = new Outbox(dir);
    this.loaded = this.outbox.load().then(k => { this.kept = k; });
    this.mirror = new MirrorStore(dir, {
      append: async d => {
        const e = decodeAppendDraft(d);
        const r = e.ok ? await this.keep({ op: 'append', code: file.code, draft: e.value }) : e;
        return r.ok ? ok(null) : r;
      },
      putDoc: (kind, n, doc) => { this.send({ t: 'put_doc', id: randomUUID(), key: `${kind}/${n}`, doc }); return Promise.resolve(); },
      putBlob: (text, hash) => { this.send({ t: 'put_blob', id: randomUUID(), hash, text }); return Promise.resolve(); },
    });
  }

  start(): void {
    // a skew ended with the update that restarted this daemon, or is found again by dialling; the rest are for good
    if (this.file.stopped !== undefined && this.file.stopped !== SKEWED) { this.status = { phase: 'stopped', why: this.file.stopped }; return; }
    this.run({ type: 'start' });
    const tick = (): void => { this.run({ type: 'tick' }); this.ticking = this.clock.after(this.state.timings.tickMs, tick); };
    this.ticking = this.clock.after(this.state.timings.tickMs, tick);
  }
  /** Through the engine, so a connection closed here is never taken for one that failed, and dialled again. */
  close(): void {
    this.run({ type: 'stop' });
    this.ticking?.();
    this.retry?.();
    for (const c of this.callers.values()) c(ok(KEPT));
    for (const w of this.waits.values()) w({ ...err(AWAY), again: true });
  }

  async forward(req: RoomRequest): Promise<Result<Answers[Op]>> {
    if (this.status.phase === 'stopped') return err(`${this.status.why ?? AWAY}; nothing was sent`);
    const online = this.status.phase === 'online';
    if (keepable(req)) {
      const r = await this.keep(req);
      if (!r.ok || r.value === KEPT) return !r.ok ? r : req.op === 'message' ? ok({ held: true }) : ok(KEPT);
      if (req.op !== 'append') return readAnswer(req.op, { status: 200, text: JSON.stringify({ ok: true, value: r.value }) });
      const line = await this.mirror.find(req.draft.id);
      return line.ok ? ok({ seq: line.value.entry.seq, hash: line.value.hash }) : line;
    }
    switch (req.op) {
      case 'put_doc': await this.mirror.putDoc(req.kind, req.name, req.doc); return ok(null);
      case 'put_blob': return online ? ok({ hash: await this.mirror.putBlob(req.text) }) : err(AWAY);
      case 'plan': { // an edit, ask or send: what comes next needs its version now
        if (!online) return err(AWAY);
        const id = randomUUID();
        const r = await this.wait(id, () => { this.send({ t: 'call', id, req }); });
        return r.ok ? readAnswer(req.op, { status: 200, text: JSON.stringify({ ok: true, value: r.value }) }) : r;
      }
      case 'join': case 'leave': case 'retire': case 'handoff': case 'claim': case 'ping': case 'inbox': case 'status':
        return err(`${req.op} is not sent to a room's host; nothing was done`);
    }
  }

  /**
   * Keeps a write (once per id: an append's own, a call's new) and starts the outbox. Online, waits up to WRITE_MS for
   * the host's answer; offline, or with no answer by then, answers KEPT, and the write goes when it can.
   */
  private async keep(req: Keepable): Promise<Result<unknown>> {
    await this.loaded;
    const id = req.op === 'append' ? req.draft.id : randomUUID();
    if (!this.kept.some(k => k.id === id)) {
      const k = { id, at: this.clock.now(), req };
      this.kept.push(k);
      await this.outbox.put(k);
    }
    if (this.status.phase !== 'online') return ok(KEPT);
    return new Promise(resolve => {
      const cancel = this.clock.after(WRITE_MS, () => { this.callers.delete(id); resolve(ok(KEPT)); });
      this.callers.set(id, r => { cancel(); this.callers.delete(id); resolve(r); });
      void this.drain();
    });
  }

  /** Sends the kept writes, first to last, each once answered; one the host may take later stays first, tried again. */
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      for (let k = this.kept[0]; k && this.state.phase === 'online' && !this.retry; k = this.kept[0]) {
        if (this.clock.now() - k.at >= KEEP_MS) { await this.end(k, err(`its host was away for ${KEEP_MS / 86_400_000} days`)); continue; }
        const r = await this.wait(k.id, () => { this.send(sent(k)); });
        if (!r.again) { this.tries = 0; await this.end(k, r); continue; }
        this.callers.get(k.id)?.(ok(KEPT)); // its caller waits no longer: it goes when it can
        if (this.state.phase !== 'online') break; // back, or closed: flush drains again
        this.retry = this.clock.after(retryIn(this.tries++, Math.random()), () => { this.retry = null; void this.drain(); });
      }
    } finally {
      this.draining = false;
      const line = endedLine(this.ended.splice(0), this.file.code);
      if (line) this.o.rooms.tell(line);
    }
  }
  /** A kept write's end: its caller's answer, or, with none waiting, a line for its author when it didn't land. */
  private async end(k: Kept, r: Result<unknown>): Promise<void> {
    this.kept = this.kept.filter(x => x !== k);
    await this.outbox.drop(k.id);
    const caller = this.callers.get(k.id);
    if (caller) caller(r);
    else if (!r.ok) this.ended.push({ kept: k, why: r.error });
  }

  /** Runs `go`, then waits up to WRITE_MS for the host's answer to `id`. */
  private wait(id: string, go: () => void): Promise<Reply> {
    return new Promise(resolve => {
      const cancel = this.clock.after(WRITE_MS, () => { this.waits.delete(id); resolve({ ...err('the room\'s host did not answer; nothing was confirmed'), again: true }); });
      this.waits.set(id, r => { cancel(); this.waits.delete(id); resolve(r); });
      go();
    });
  }

  private run(event: LinkEvent): void {
    const r = step(this.state, event, this.clock.now());
    this.state = r.state;
    for (const fx of r.effects) this.effect(fx);
  }

  private effect(fx: LinkEffect): void {
    switch (fx.type) {
      case 'dial': void this.dial(fx.conn); break;
      case 'close': this.conns.get(fx.conn)?.close(); this.conns.delete(fx.conn); break;
      case 'ping': this.send({ t: 'ping', n: ++this.pings }); break;
      case 'subscribe':
        this.subscribing = fx.conn;
        this.chain = this.chain.then(async () => {
          const h = fx.fresh ? null : await this.mirror.head();
          this.send({ t: 'subscribe', after_seq: h?.ok ? h.value.seq : 0, hash: h?.ok ? h.value.hash : '' });
        });
        break;
      case 'flush':
        this.chain = this.chain.then(async () => {
          for (const kind of DOC_KINDS) if (kind !== 'presence') await this.mine(kind);
          this.retry?.(); // back: what waited on a backoff goes now
          this.retry = null;
          void this.drain();
        });
        break;
      case 'here': this.chain = this.chain.then(() => this.mine('presence')); break;
      case 'setTimer':
        this.timers.get(fx.name)?.();
        this.timers.set(fx.name, this.clock.after(fx.ms, () => { this.timers.delete(fx.name); this.run({ type: 'timer', name: fx.name }); }));
        break;
      case 'clearTimer': this.timers.get(fx.name)?.(); this.timers.delete(fx.name); break;
      case 'status': this.status = { phase: fx.phase, why: fx.why }; this.o.phase?.(this.file.code, fx.phase); break;
      case 'finish': void this.finish(fx.why); break;
    }
  }

  /** Sends the member's own document as it is here, for the host to have again. */
  private async mine(kind: DocKind): Promise<void> {
    const doc = await this.mirror.getDoc(kind, this.file.name);
    if (doc) this.send({ t: 'put_doc', id: randomUUID(), key: `${kind}/${this.file.name}`, doc });
  }

  /** Kicked, refused or a skew: for good. The link file says so, so a restart does not dial again. */
  private async finish(why: string): Promise<void> {
    this.close();
    await writeAtomic(linkFile(this.o.home, await fileKey(this.file.code)), JSON.stringify({ ...this.file, stopped: why }));
  }

  private async dial(conn: number): Promise<void> {
    const { code, name } = this.file;
    try {
      const stream = await this.o.dial(this.file.via, code);
      const payload = Buffer.from(JSON.stringify({ code, name, machine: this.o.machine }));
      const ch = await connect(stream, { s: this.o.key, rs: Buffer.from(this.file.hostKey, 'base64url'), payload });
      if (this.state.conn !== conn) { ch.close(); return; }
      this.conns.set(conn, ch);
      ch.onMessage(b => { this.chain = this.chain.then(() => this.on(conn, b.toString('utf8'))).catch(() => undefined); });
      ch.onClose(e => { this.conns.delete(conn); this.run({ type: 'failed', conn, why: e?.message ?? 'the host closed the connection' }); });
      ch.send(Buffer.from(encode(hello(name, this.o.machine))));
    } catch (e) {
      this.run({ type: 'failed', conn, why: e instanceof Error ? e.message : String(e) });
    }
  }

  private async on(conn: number, text: string): Promise<void> {
    const r = decodeToLink(text);
    if (!r.ok || !r.value) return;
    const m = r.value;
    switch (m.t) {
      case 'hello': {
        const a = negotiate(hello(this.file.name, this.o.machine), m);
        if (a.ok) this.run({ type: 'connected', conn });
        else this.run({ type: 'bye', conn, reason: 'skew', why: skewLine(a.update, 'the host') });
        return;
      }
      case 'ping': this.send({ t: 'pong', n: m.n }); return;
      case 'pong': this.run({ type: 'pong', conn }); return;
      case 'snapshot': await this.mirror.reset(m.snapshot); return;
      case 'lines': {
        const x = await this.mirror.extend(m.lines);
        if (!x.ok) { this.run({ type: 'fork', conn }); return; }
        if (this.subscribing === conn) { this.subscribing = null; this.run({ type: 'synced', conn }); }
        return;
      }
      case 'put_doc': {
        const [kind, who] = m.key.split('/');
        const k = DOC_KINDS.find(d => d === kind);
        // my own documents are mine to send, except my read place, which another machine of mine may have moved on
        const doc = k && who !== undefined && (who !== this.file.name || k === 'read') ? decodeDoc(k, m.doc) : null;
        if (k && doc?.ok) await this.mirror.hostDoc(k, who ?? '', doc.value);
        return;
      }
      case 'put_blob': await this.mirror.hostBlob(m.text); return;
      case 'message': {
        // one held for this member comes sealed to this machine's key; answered, so one nobody here took stays held
        const text = m.sealed === undefined ? m.text : open(m.sealed, this.o.key);
        const took = text !== null && this.o.rooms.receive(this.file.code, m.to, m.from, text, m.at);
        if (m.id !== undefined) this.send(took ? { t: 'ack', id: m.id } : { t: 'refused', id: m.id, reason: text === null ? 'not sealed to this machine' : 'no session here' });
        return;
      }
      case 'told': this.o.rooms.tell(m.text); return;
      case 'ack': case 'refused': case 'answer':
        this.waits.get(m.id)?.(m.t === 'refused' ? { ...err(m.reason), ...(m.again && { again: true }) } : ok(m.t === 'answer' ? m.value : null));
        return;
      case 'bye': this.run({ type: 'bye', conn, reason: m.reason }); return;
    }
  }

  /** On the live connection, if there is one; nothing otherwise (the engine re-sends what must be). */
  private send(m: ToHost): void {
    const ch = this.state.conn === null ? undefined : this.conns.get(this.state.conn);
    try { ch?.send(Buffer.from(encode(m))); } catch { /* closing: its close is the engine's event */ }
  }
}
