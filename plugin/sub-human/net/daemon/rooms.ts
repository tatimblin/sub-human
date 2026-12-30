// What the daemon does with each request (core/api.ts). Rooms hosted here are FsStores, one promise chain per room, so
// writes in this daemon never wait on each other's file lock: the lock only guards against a second daemon, and a
// laptop asleep mid-append can't make a waiter here break a live lock. The rules are core's (plans.ts, tasks.ts); this
// only applies them to the room's state and appends what they return. Rooms hosted elsewhere go to `links`; for rooms
// hosted here, net/host.ts writes what its links send through handle() with the link's machine, and follows each room.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import type { Answers, Message, Op, PlanAct, RoomRequest, TaskAct } from '../../core/api.js';
import { API_VERSION, CODE, HOST_AWAY, SESSION_ID, pingedFile, acceptAppend, refusedAppend, sessionFile } from '../../core/api.js';
import { sha256 } from '../../core/hash.js';
import { Pointers } from './pointers.js';
import { asRoom, fold } from '../../core/fold.js';
import { Chains } from '../../core/chains.js';
import { pick } from '../../core/join.js';
import type { Docs, Draft, Kind, StoreDraft, LogLine, RoomState, Snapshot } from '../../core/entries.js';
import { applyPlan, decide, latestVersion } from '../../core/plans.js';
import type { Texts } from '../../core/plans.js';
import type { Result } from '../../core/result.js';
import { err, ok } from '../../core/result.js';
import { applyTask } from '../../core/tasks.js';
import type { FsStore } from '../../store/fs-store.js';
import { openFsStore } from '../../store/fs-store.js';
import { nextSnapshot } from '../../store/store.js';
import { RETAIN_MS, dropOld, unused } from '../../store/retention.js';
import { fatal, probe, writeAtomic } from '../../store/atomic.js';
import { fileKey, roomDir } from '../../home.js';
import { seal } from '../seal.js';
import { HELD_MS, Held } from './held.js';
import { isHere, isMember } from '../../core/entries.js';

/** Rooms hosted on another machine: their writes and messages go over that room's link (net/link.ts). */
export interface Links {
  hosts(code: string): boolean;
  forward(code: string, req: RoomRequest): Promise<Result<Answers[Op]>>;
  /** For a room hosted here: a message to a member on another machine, over their links; true once a session took it. */
  relay(code: string, to: string, from: string, text: string): Promise<boolean>;
  /** For a room hosted here: the link keys of a member's machines, what a message held for them is sealed to. */
  keys(code: string, name: string): string[];
  /** For a room hosted here: a line for a member's person, over their links; false when none is up. */
  tell(code: string, name: string, line: string): boolean;
  /** Such a room's state as this machine's copy holds it, or null when there is none. */
  state(code: string): Promise<RoomState | null>;
  /** R3: closes the room's link for good and deletes its file (the copy is the caller's to delete). */
  forget(code: string): Promise<void>;
  /** Such a room's member name for this machine: the one its host let it in as. */
  name?(code: string): string | undefined;
  /** Whether such a room's host answers now. */
  online?(code: string): boolean;
}
/** No links: every room is hosted here. */
export const NO_LINKS: Links = {
  hosts: () => false,
  forward: () => Promise.resolve(err(HOST_AWAY)),
  relay: () => Promise.resolve(false),
  keys: () => [],
  tell: () => false,
  state: () => Promise.resolve(null),
  forget: () => Promise.resolve(),
};
/** A link following a room hosted here: each line placed and each document put, as they happen. */
export interface Follower { line(l: LogLine): void; doc(key: string, doc: unknown): void }
/** What a follower starts from: the lines after its cursor, or (off the host's chain, or new) a snapshot first. */
export interface Start { readonly snapshot: Snapshot | null; readonly lines: readonly LogLine[]; readonly docs: Docs }

/** Entries only the host writes, from its own rules; a caller asks for them with plan and task. */
const HOST_KINDS: ReadonlySet<Kind> = new Set<Kind>([
  'plan', 'plan_ask', 'plan_answer', 'decision', 'plan_sent', 'plan_accept', 'task', 'invite', 'admit', 'kick',
]);
/** Messages kept per inbox until taken, and appended ids remembered per room; the oldest go first. */
const INBOX_MAX = 100;
const IDS_MAX = 10_000;
const DAY_MS = 24 * 3600_000;
/** The chain every join runs on. */
const OPEN = '#open';
/** How long status trusts its last write probe of the home. */
const PROBE_MS = 5000;

interface Placed { readonly seq: number; readonly hash: string }
interface Room { readonly store: FsStore; snap: Snapshot; readonly ids: Map<string, Placed>; readonly followers: Set<Follower>; readonly held: Held }
/** A session's rooms (code → its name there) and when it was last heard from. */
interface Session { at: number; cc?: string; readonly rooms: Map<string, string> }
interface Writer { readonly code: string; readonly from: string }
/** The link a write came over: its machine, and for a call the id its entries are named from (`id:0`, `id:1`, …). */
interface Via { readonly machine: string; readonly id?: string }

export interface RoomsOptions {
  readonly home: string;
  readonly now: () => number;
  readonly machine: string;
  /** A session not heard from for this long is gone. */
  readonly idleMs: number;
  /** In [0, 1): what a fresh room code is drawn from. */
  readonly random: () => number;
}

export class Rooms {
  private readonly o: RoomsOptions;
  private readonly rooms = new Map<string, Room>();
  private readonly chains = new Chains();
  private readonly sessions = new Map<string, Session>();
  /** By session and code, so a session in two rooms keeps both. */
  private readonly inboxes = new Map<string, Message[]>();
  /** When a request last succeeded; the daemon's start counts as one. */
  lastSeen: number;
  /** Rooms hosted elsewhere: the daemon sets net/'s once it is made from these rooms. */
  links: Links;

  private readonly pointers: Pointers;
  /** When each session last pinged: what liveness reads (core/api.ts LIVE_MS). Kept a day. */
  private readonly pinged = new Map<string, number>();
  /** Debug lines, and lines for the person, for the next ping to take (core/api.ts ping). */
  private notes: string[] = [];
  private told: string[] = [];
  /** The last write probe of the home: when (real time, so a test's clock never holds it), and the code it failed with. */
  private probed: { readonly at: number; readonly why: string | null } | null = null;

  constructor(o: RoomsOptions) {
    this.o = o;
    this.lastSeen = o.now();
    this.links = NO_LINKS;
    this.pointers = new Pointers({
      home: o.home, now: o.now, pingedAt: id => this.pinged.get(id),
      left: p => this.handle({ op: 'append', code: p.code, draft: { kind: 'left', from: p.name, by: 'system', id: p.leave } }),
      away: p => this.handle({ op: 'put_doc', code: p.code, kind: 'presence', name: p.name, doc: { name: p.name, state: 'away', at: this.o.now() } }),
      // the last session here left a room hosted elsewhere: its link and copy go, so its line can be joined again
      // (checked again behind every join, then on the room's chain, so a session that joined meanwhile keeps it)
      emptied: code => this.chains.run(OPEN, () => this.chains.run(code, async () => { if (this.links.hosts(code) && !(await this.pointers.holds(code))) await this.drop(code); })),
    });
  }

  /** A debug line for the next ping to take. */
  note(line: string): void { this.notes.push(line); }
  /** A line for the person, for the next ping from a session to take and say. */
  tell(line: string): void { this.told.push(line); }

  /**
   * `link` names the machine of a link a write came over; with none, it came from this machine. Only a request that
   * succeeds keeps the daemon up.
   */
  async handle(req: RoomRequest, link?: Via): Promise<Result<Answers[Op]>> {
    const r = await this.act(req, link);
    if (r.ok) this.lastSeen = this.o.now();
    return r;
  }

  private act(req: RoomRequest, link?: Via): Promise<Result<Answers[Op]>> {
    const { links } = this;
    const now = this.o.now();
    const machine = link?.machine ?? this.o.machine;
    switch (req.op) {
      case 'append': {
        const { code, draft } = req;
        if (HOST_KINDS.has(draft.kind)) return refuse(`a ${draft.kind} entry is the host's to write; nothing was written`);
        const why = refusedAppend(draft, link ? 'link' : 'socket', [...this.live()].some(([, s]) => s.rooms.get(code) === draft.from));
        if (why) return refuse(`${why}; nothing was written`);
        if (links.hosts(code)) return links.forward(code, req);
        return this.queue(code, async room => {
          const seen = room.ids.get(draft.id);
          if (seen) return ok(seen); // a retry of a write that was stored
          const a = acceptAppend(room.snap.state, draft, code);
          if (!a.ok) return a;
          return a.value === 'same' ? ok({ seq: room.snap.state.seq, hash: room.snap.state.hash }) : this.place(room, { ...draft, at: now, machine });
        });
      }
      case 'plan':
        return links.hosts(req.code) ? links.forward(req.code, req) : this.queue(req.code, room => this.plan(room, req, link?.id));
      case 'task':
        return links.hosts(req.code) ? links.forward(req.code, req) : this.queue(req.code, room => this.task(room, req, link?.id));
      case 'put_doc':
        if (links.hosts(req.code)) return links.forward(req.code, req);
        return this.queue(req.code, async room => {
          if (!isMember(room.snap.state, req.name)) return err(`${req.name} is not in ${req.code}; nothing was written`);
          // a presence is one machine's: `presence/NAME@MACHINE`, stamped with the writer's machine; the store renews
          // the tail's documents stamp
          const doc = req.doc;
          if ('state' in doc) {
            const stamped = { ...doc, machine };
            await room.store.putDoc('presence', `${req.name}@${machine}`, stamped);
            for (const f of room.followers) f.doc(`presence/${req.name}@${machine}`, stamped);
          } else {
            await room.store.putDoc(req.kind, req.name, doc);
            for (const f of room.followers) f.doc(`${req.kind}/${req.name}`, doc);
          }
          return ok(null);
        });
      case 'put_blob':
        if (links.hosts(req.code)) return links.forward(req.code, req);
        return this.queue(req.code, async room => ok({ hash: await room.store.putBlob(req.text) }));
      case 'join': return this.chains.run(OPEN, () => this.join(req));
      case 'leave': return this.pointers.leave(req.id);
      case 'retire': return this.pointers.retire(req.id);
      case 'handoff': return this.pointers.handoff(req.id, req.cwd);
      case 'claim': return this.pointers.claim(req.id, req.cwd);
      case 'ping': return this.ping(req, now);
      case 'message': return this.message(req, now);
      case 'inbox': {
        const s = this.sessions.get(req.session);
        if (s) s.at = now; // asked every second, so a session is here again as soon as its machine wakes, not at its next ping
        const messages = [...s?.rooms.keys() ?? []].flatMap(code => {
          const key = `${req.session}\n${code}`, got = this.inboxes.get(key) ?? [];
          this.inboxes.delete(key);
          return got;
        });
        return Promise.resolve(ok({ messages }));
      }
      case 'status': return this.status(req.session);
    }
  }

  /** Keeps the session live and its pointer fresh; a session first heard from leaves a marker, which outlives this daemon. */
  private async ping(req: Extract<RoomRequest, { op: 'ping' }>, now: number): Promise<Result<Answers['ping']>> {
    if (SESSION_ID.test(req.session)) {
      const d = new Date(now);
      void fs.utimes(sessionFile(this.o.home, req.session), d, d).catch(() => undefined); // still alive: keep its pointer
      // a home that takes no writes at all is the daemon's end (net/daemon.ts); any other failure only loses the marker
      if (!this.pinged.has(req.session)) await writeAtomic(pingedFile(this.o.home, req.session), '').catch((e: unknown) => { if (fatal(e)) throw e; });
    }
    this.pinged.set(req.session, now);
    for (const [id, at] of this.pinged) if (now - at > DAY_MS) this.pinged.delete(id);
    const s = this.sessions.get(req.session) ?? { at: now, rooms: new Map<string, string>() };
    s.at = now;
    if (req.cc !== undefined) s.cc = req.cc;
    if (req.code !== undefined && req.name !== undefined) {
      s.rooms.set(req.code, req.name);
      if (!this.links.hosts(req.code)) void this.release(req.code, req.name);
    }
    this.sessions.set(req.session, s);
    for (const [id, x] of this.sessions) if (now - x.at > this.o.idleMs) this.sessions.delete(id);
    const notes = this.notes.splice(0), told = this.told.splice(0);
    return ok(notes.length || told.length ? { notes, ...(told.length && { told }) } : null);
  }

  private async status(session: string | undefined): Promise<Result<Answers['status']>> {
    const live = [...this.live()];
    const cc = [...new Set(live.flatMap(([, s]) => (s.cc === undefined ? [] : [s.cc])))].sort();
    const pinged = session === undefined ? {} : { pinged: this.pinged.has(session) || (await fs.access(pingedFile(this.o.home, session)).then(() => true, () => false)) };
    const why = await this.writable();
    return ok({ version: API_VERSION, pid: process.pid, sessions: live.length, cc, ...pinged, ...(why !== null && { unwritable: why }) });
  }

  /** Null when a file can be made in the home, else the code it failed with. */
  private async writable(): Promise<string | null> {
    if (this.probed && Date.now() - this.probed.at < PROBE_MS) return this.probed.why;
    const e = await probe(this.o.home);
    this.probed = { at: Date.now(), why: e === null ? null : fatal(e) };
    return this.probed.why;
  }

  /**
   * R3: deletes each room here, hosted here or a copy with its link, that no pointer or fresh handoff holds and nobody
   * has used for RETAIN_MS, with one debug line; and the ping markers a day old.
   */
  async sweep(): Promise<void> {
    for (const code of await this.codes()) {
      if (await this.pointers.holds(code)) continue;
      await this.chains.run(code, async () => {
        const dir = roomDir(this.o.home, await fileKey(code));
        if (!(await unused(dir, this.o.now()))) return;
        await this.drop(code);
        this.notes.push(`sub-human: deleted room ${code}: nobody had been in it for ${RETAIN_MS / DAY_MS} days`);
      });
    }
    await dropOld(`${this.o.home}/pinged`, this.o.now() - DAY_MS);
  }

  /** The room's link forgotten, then its folder removed. */
  private async drop(code: string): Promise<void> {
    this.rooms.delete(code);
    await this.links.forget(code);
    await fs.rm(roomDir(this.o.home, await fileKey(code)), { recursive: true, force: true });
  }

  private async codes(): Promise<string[]> {
    return (await fs.readdir(`${this.o.home}/rooms`).catch(() => [])).filter(c => CODE.test(c));
  }

  /** A private message into the inbox of each session here that is `to` in the room; false when there is none. */
  receive(code: string, to: string, from: string, text: string, at: number = this.o.now()): boolean {
    const ids = [...this.live()].filter(([, s]) => s.rooms.get(code) === to).map(([id]) => id);
    for (const id of ids) {
      const key = `${id}\n${code}`;
      this.inboxes.set(key, [...(this.inboxes.get(key) ?? []), { code, from, text, at }].slice(-INBOX_MAX));
    }
    return ids.length > 0;
  }

  /** To a session of `to` here, over their link, or through the room's host; else, in a room hosted here, held (R6). */
  private async message(req: Extract<RoomRequest, { op: 'message' }>, now: number): Promise<Result<Answers[Op]>> {
    const { code, to, from, text } = req;
    if (this.receive(code, to, from, text, now)) return ok(null);
    if (this.links.hosts(code)) return this.links.forward(code, req);
    if (await this.links.relay(code, to, from, text)) return ok(null);
    if (!this.rooms.has(code) && !(await fs.stat(roomDir(this.o.home, await fileKey(code))).then(() => true, () => false))) {
      return err(`${to} has no session in ${code} now; nothing was sent`);
    }
    return this.queue(code, async room => {
      if (!isMember(room.snap.state, to)) return err(`${to} is not in ${code}; nothing was sent`);
      await this.expire(room, code);
      // sealed to each machine of theirs that comes over a link; in the clear only for one here, as the log is
      const keys = this.links.keys(code, to);
      const here = !keys.length || (await room.store.getDoc('presence', `${to}@${this.o.machine}`)) !== null;
      const sealed = Object.fromEntries(keys.map(k => [k, seal(text, Buffer.from(k, 'base64url'))]));
      await room.held.add({ id: randomUUID(), to, from, at: now, ...(here && { text }), ...(keys.length > 0 && { sealed }) });
      return ok({ held: true as const });
    });
  }
  /** The messages held for `name` that a session here can read, into its inbox. */
  private release(code: string, name: string): Promise<Result<null>> {
    return this.queue(code, async room => {
      await this.expire(room, code);
      const took = (await room.held.all()).filter(m => m.to === name && m.text !== undefined && this.receive(code, name, m.from, m.text, m.at));
      await room.held.remove(took.map(m => m.id));
      return ok(null);
    });
  }
  /** For the host's link to `name`'s machine: what is held for them, sealed to its key, oldest first. */
  async heldFor(code: string, name: string, key: string): Promise<{ id: string; from: string; at: number; sealed: string }[]> {
    const r = await this.queue(code, async room => {
      await this.expire(room, code);
      return ok((await room.held.all()).flatMap(m => (m.to === name && m.sealed?.[key] !== undefined ? [{ id: m.id, from: m.from, at: m.at, sealed: m.sealed[key] }] : [])));
    });
    return r.ok ? r.value : [];
  }
  /** A held message one of its member's sessions took. */
  async unhold(code: string, id: string): Promise<void> { await this.queue(code, async room => { await room.held.remove([id]); return ok(null); }); }
  /** Messages held too long go, each told to its sender: here, over their link, or noted. */
  private async expire(room: Room, code: string): Promise<void> {
    for (const m of await room.held.expire(this.o.now())) {
      const line = `your Claude's message to ${m.to} in ${code} wasn't delivered: they weren't back within ${HELD_MS / DAY_MS} days`;
      if ([...this.live()].some(([, s]) => s.rooms.get(code) === m.from)) this.tell(line);
      else if (!this.links.tell(code, m.from, line)) this.note(`sub-human: ${line} (${m.from} wasn't here to be told)`);
    }
  }

  /** The rooms a session here is in; its name in one; whether any live session is in `code`. */
  roomsOf(session: string): string[] { return [...this.sessions.get(session)?.rooms.keys() ?? []]; }
  nameIn(session: string, code: string): string | undefined { return this.sessions.get(session)?.rooms.get(code); }
  present(code: string): boolean { return [...this.live()].some(([, s]) => s.rooms.has(code)); }

  /** A member's machine that went silent (net/host.ts): away there since `at`, unless a session's end said so already. */
  async gone(l: { readonly code: string; readonly name: string; readonly machine: string }, at: number): Promise<void> {
    const room = await this.room(l.code), was = room.ok ? await room.value.store.getDoc('presence', `${l.name}@${l.machine}`) : null;
    if (was && was.state !== 'away') await this.act({ op: 'put_doc', code: l.code, kind: 'presence', name: l.name, doc: { name: l.name, state: 'away', at } }, l);
  }

  /** The room's state now, after every write already under way. */
  state(code: string): Promise<Result<RoomState>> { return this.queue(code, room => Promise.resolve(ok(asRoom(room.snap.state)))); }
  async blob(code: string, hash: string): Promise<string | null> {
    const room = await this.room(code);
    return room.ok ? room.value.store.getBlob(hash) : null;
  }

  /**
   * Starts `f` following the room after the cursor (seq and hash; 0 for a new mirror): in the room's chain, so no line
   * falls between what it starts from and what it is then told. The returned function stops it.
   */
  follow(code: string, seq: number, hash: string, f: Follower): Promise<Result<{ start: Start; stop: () => void }>> {
    return this.queue(code, async room => {
      const docs = await room.store.docs();
      const after = seq > 0 ? await room.store.read(seq, hash) : null;
      let start: Start;
      if (after?.ok) start = { snapshot: null, lines: after.value, docs };
      else {
        const c = await room.store.catchup();
        if (!c.ok) return c;
        start = { snapshot: c.value.snapshot ?? nextSnapshot(null, []), lines: c.value.lines, docs };
      }
      room.followers.add(f);
      return ok({ start, stop: () => { room.followers.delete(f); } });
    });
  }

  /** The host's own entries (U15's admission and kicks), placed in order in the room's chain. */
  write(code: string, drafts: readonly Draft[]): Promise<Result<Placed | null>> {
    return this.queue(code, room => this.commit(room, drafts));
  }

  /**
   * A bare /room, on one chain so two first opens make one room: core/join.ts picks the room; `joined` only when the
   * name isn't a member; then an idle presence here (which makes the room open), the pointer and the cwd's last room.
   */
  private async join(req: Extract<RoomRequest, { op: 'join' }>): Promise<Result<Answers['join']>> {
    const rooms = new Map<string, RoomState>(), away = new Set<string>();
    for (const code of await this.codes()) {
      if (this.links.hosts(code)) {
        if (!this.links.online?.(code)) away.add(code);
        const s = await this.links.state(code); // a room hosted elsewhere, as its copy here stands
        if (s) rooms.set(code, s);
        continue;
      }
      const room = await this.room(code);
      if (room.ok) rooms.set(code, fold(room.value.snap, [], await room.value.store.docs()));
    }
    const last = await this.pointers.last(req.cwd);
    const p = pick({ rooms, away, name: req.name, random: this.o.random, ...(req.code !== undefined && { asked: req.code }), ...(last !== null && { last }) });
    if (!p.ok) return p;
    if ('rooms' in p.value) return ok({ rooms: p.value.rooms });
    const { code, fresh } = p.value;
    const as = this.links.hosts(code) ? this.links.name?.(code) : undefined; // a room hosted elsewhere: the name it let this machine in as
    if (as !== undefined && as !== req.name) return this.join({ ...req, code, name: as });
    const state = rooms.get(code);
    const me = state?.members.find(m => m.name === req.name);
    if (me?.kicked) return err(`${req.name} was removed from ${code}.`);
    if (me?.machine === undefined) {
      const where = { ...(req.repo !== undefined && { repo: req.repo }), ...(req.branch !== undefined && { branch: req.branch }) };
      const j = await this.handle({ op: 'append', code, draft: { kind: 'joined', from: req.name, by: 'system', id: randomUUID(), ...where } });
      if (!j.ok) return j;
    }
    const here = await this.handle({ op: 'put_doc', code, kind: 'presence', name: req.name, doc: { name: req.name, state: 'idle', at: this.o.now() } });
    if (!here.ok) return here;
    const t = await this.pointers.write(req.id, { code, name: req.name, leave: req.leave });
    if (!t.ok) return t;
    await this.pointers.setLast(req.cwd, code);
    const others = (state?.members ?? []).filter(m => isHere(m) && m.name !== req.name).map(m => m.name);
    return ok({ code, title: t.value.title, opened: fresh, others });
  }

  /** Settles once every write started so far has finished. */
  drain(): Promise<void> { return this.chains.drain(); }

  private async plan(room: Room, req: Writer & PlanAct, id?: string): Promise<Result<Answers['plan']>> {
    const s = asRoom(room.snap.state);
    const again = id === undefined ? undefined : room.ids.get(`${id}:0`);
    if (again) return ok({ ...again, latest: latestVersion(s, req.name) }); // a call sent again: it landed the first time
    const applied = applyPlan(s, req, req.act === 'edit' ? await sha256(req.text) : '', req.act === 'answer' ? await texts(room, [req.name]) : () => '');
    if (!applied.ok) return applied;
    if ('refused' in applied.value) return ok({ refused: applied.value.refused, latest: latestVersion(s, req.name) });
    // the base is checked before the text is stored, so a refused edit leaves no file behind
    if (req.act === 'edit') await room.store.putBlob(req.text);
    const r = await this.commit(room, applied.value.drafts, id);
    const after = asRoom(room.snap.state);
    return r.ok ? ok({ seq: after.seq, hash: after.hash, latest: latestVersion(after, req.name) }) : r;
  }

  private async task(room: Room, req: Writer & TaskAct, id?: string): Promise<Result<Answers['task']>> {
    const s = asRoom(room.snap.state);
    const again = id === undefined ? undefined : room.ids.get(`${id}:0`);
    if (again) return ok({ ...again, n: 'n' in req ? req.n : s.tasks.findLast(t => t.title === req.title)?.n ?? 0 });
    const applied = applyTask(s, req);
    if (!applied.ok) return applied;
    const r = await this.commit(room, applied.value.drafts, id);
    return r.ok ? ok({ seq: room.snap.state.seq, hash: room.snap.state.hash, n: applied.value.n }) : r;
  }

  /** A rule's entries, stamped by the host and placed in order; the last one placed, or null for none. */
  private async commit(room: Room, drafts: readonly Draft[], id?: string): Promise<Result<Placed | null>> {
    let last: Placed | null = null;
    for (const [i, d] of drafts.entries()) {
      const r = await this.place(room, { ...d, id: id === undefined ? randomUUID() : `${id}:${i}`, at: this.o.now(), machine: this.o.machine });
      if (!r.ok) return r;
      last = r.value;
    }
    return ok(last);
  }

  private async place(room: Room, d: StoreDraft): Promise<Result<Placed>> {
    const line = await room.store.append(d);
    if (!line.ok) return line;
    room.snap = nextSnapshot(room.snap, [line.value]);
    const placed = { seq: line.value.entry.seq, hash: line.value.hash };
    remember(room.ids, d.id, placed);
    for (const f of room.followers) f.line(line.value);
    if (d.kind === 'kick') {
      // a kicked member who was asked never blocks a decision (core/plans.ts decide)
      const s = asRoom(room.snap.state);
      const t = await texts(room, s.plans.map(p => p.name));
      const decided = await this.commit(room, s.plans.flatMap(p => decide(s, p.name, d.from, t)));
      if (!decided.ok) return decided;
    }
    return ok(placed);
  }

  /** Runs `fn` on the room after every earlier call on it has finished. */
  private queue<T>(code: string, fn: (room: Room) => Promise<Result<T>>): Promise<Result<T>> {
    return this.chains.run(code, async () => {
      const room = await this.room(code);
      return room.ok ? fn(room.value) : room;
    });
  }

  private async room(code: string): Promise<Result<Room>> {
    const known = this.rooms.get(code);
    if (known) return ok(known);
    const store = await openFsStore({ home: this.o.home, code, now: this.o.now });
    if (!store.ok) return store;
    const c = await store.value.catchup();
    if (!c.ok) return err(`room ${code}'s log can't be read (${c.error}); nothing was written`);
    // the ids of the last IDS_MAX lines, not just those since the snapshot: a write kept a week is still known
    const head = c.value.lines.at(-1)?.entry.seq ?? c.value.snapshot?.state.seq ?? 0;
    const tail = await store.value.read(Math.max(0, head - IDS_MAX));
    const ids = new Map<string, Placed>();
    for (const l of tail.ok ? tail.value : c.value.lines) remember(ids, l.entry.id, { seq: l.entry.seq, hash: l.hash });
    const room = { store: store.value, snap: nextSnapshot(c.value.snapshot, c.value.lines), ids, followers: new Set<Follower>(), held: new Held(roomDir(this.o.home, await fileKey(code))) };
    this.rooms.set(code, room);
    return ok(room);
  }

  private *live(): Iterable<[string, Session]> {
    const now = this.o.now();
    for (const e of this.sessions) if (now - e[1].at <= this.o.idleMs) yield e;
  }
}

/** The latest text of each named plan, for the rules that read a plan's parts. */
async function texts(room: Room, names: readonly string[]): Promise<Texts> {
  const known = new Map<string, string>();
  for (const n of names) {
    const v = latestVersion(asRoom(room.snap.state), n);
    if (v) known.set(v.hash, (await room.store.getBlob(v.hash)) ?? '');
  }
  return hash => known.get(hash) ?? '';
}
function remember(ids: Map<string, Placed>, id: string, p: Placed): void {
  ids.set(id, p);
  for (const k of ids.keys()) { if (ids.size <= IDS_MAX) break; ids.delete(k); }
}
function refuse(error: string): Promise<Result<never>> { return Promise.resolve(err(error)); }
