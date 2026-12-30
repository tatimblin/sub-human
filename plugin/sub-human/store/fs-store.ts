// A room's files on disk (layout in home.ts), the host's and a copy's alike: an append-only log.jsonl written under the
// lock and fsynced, a snapshot every SNAPSHOT_EVERY entries, latest-wins documents and plan blobs written crash-safe, and
// the tail file a follower polls. A copy's log starts at its host's snapshot instead of entry 1 (mirror-store.ts). A line
// cut short by a crash has no newline yet: readers skip it and the next write drops it.
import fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import type { DocKind, DocKinds, Docs, LogLine, Snapshot, StoreDraft } from '../core/entries.js';
import { replaces } from '../core/entries.js';
import { SNAPSHOT_EVERY, snapshotDue } from '../core/fold.js';
import { parseDoc, parseSnapshot } from '../core/schema.js';
import type { Result } from '../core/result.js';
import { err, ok } from '../core/result.js';
import { blobFile, docDir, docFile, fileKey, lockFile, logFile, roomDir, snapshotFile, tailFile } from '../home.js';
import { writeAtomic } from './atomic.js';
import type { LockOptions } from './lock.js';
import { withLock } from './lock.js';
import type { Catchup, Head, RoomStore, Tail } from './store.js';
import { BLOB_HASH, headBefore, headOf, lineHash, nextSnapshot, parseTail, placeLine, tailText, verifyLines } from './store.js';
import { sha256 } from '../core/hash.js';

export interface FsStoreOptions {
  readonly home: string;
  readonly code: string;
  /** The host's clock, for the tail file. */
  readonly now?: () => number;
  readonly every?: number;
  readonly lock?: LockOptions;
}

/** The store of room `code` under `home`; an empty code names no room. */
export async function openFsStore(o: FsStoreOptions): Promise<Result<FsStore>> {
  if (o.code === '') return err('no room code; nothing was opened');
  return ok(new FsStore(roomDir(o.home, await fileKey(o.code)), o));
}

export class FsStore implements RoomStore {
  private readonly dir: string;
  private readonly now: () => number;
  private readonly every: number;
  private readonly lock: LockOptions;
  /** The seq of the last snapshot seen; snapshots only move forward, so a low guess costs one read. */
  private snapped = 0;

  /** `dir` is the room's directory; openFsStore finds it. */
  constructor(dir: string, o: Omit<FsStoreOptions, 'home' | 'code'> = {}) {
    this.dir = dir;
    this.now = o.now ?? Date.now;
    this.every = o.every ?? SNAPSHOT_EVERY;
    this.lock = o.lock ?? {};
  }

  append(draft: StoreDraft): Promise<Result<LogLine>> {
    return this.write(async head => {
      const placed = placeLine(draft, head);
      if (!placed.ok) return placed;
      const { line, entry } = placed.value, hash = await lineHash(line);
      return ok({ lines: [line], head: { seq: entry.seq, hash }, value: { entry, hash } });
    });
  }

  /**
   * The one way lines enter a log, the host's or a copy: under the lock, after its last whole line (a torn one nobody was
   * told of is cut), fsynced; then the tail moves, keeping its documents stamp, and a due snapshot is taken. `make` gets
   * the head and answers the lines after it; its error writes nothing.
   */
  async write<T>(make: (head: Head) => Promise<Result<{ readonly lines: readonly string[]; readonly head: Head; readonly value: T }>>): Promise<Result<T>> {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const r = await withLock(lockFile(this.dir), () => this.logged(async (fh, at, end, size) => {
      if (end < size) await fh.truncate(end);
      if (!at.ok) return at;
      const made = await make(at.value);
      if (!made.ok) return made;
      const { lines, head, value } = made.value;
      await fh.write(lines.map(l => `${l}\n`).join(''));
      await fh.sync();
      await this.writeTail(head, (await this.readTail())?.docs);
      if (snapshotDue(head.seq, this.snapped, this.every)) await this.snapshot(head.seq);
      return ok(value);
    }), this.lock);
    return r.ok ? r.value : r;
  }
  /** The log started over at a host's snapshot: the lines after it follow with write. */
  async reset(snap: Snapshot): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const r = await withLock(lockFile(this.dir), async () => {
      await writeAtomic(snapshotFile(this.dir), JSON.stringify(snap));
      await writeAtomic(logFile(this.dir), '');
      this.snapped = snap.state.seq;
      await this.writeTail({ seq: snap.state.seq, hash: snap.state.hash }, undefined);
    }, this.lock);
    if (!r.ok) throw new Error(r.error);
  }

  /** Runs `fn` on the open log, its head (a copy with no line yet stands at its snapshot) and where its last whole line ends. */
  private async logged<T>(fn: (fh: FileHandle, head: Result<Head>, end: number, size: number) => Promise<T>): Promise<T> {
    const fh = await fs.open(logFile(this.dir), 'a+', 0o600);
    try {
      const { size } = await fh.stat();
      const { last, end } = await lastLine(fh, size);
      return await fn(fh, last === undefined ? ok(await this.start()) : await headOf(last), end, size);
    } finally { await fh.close(); }
  }
  /** Where the log starts when it holds no line: a copy's snapshot, else nothing. */
  private async start(): Promise<Head> { const { seq, hash } = (await this.readSnapshot())?.state ?? { seq: 0, hash: '' }; return { seq, hash }; }

  /** Under the lock: the snapshot after the newest line, unless a newer one is there or the log forked. */
  private async snapshot(seq: number): Promise<void> {
    const snap = await this.readSnapshot();
    this.snapped = snap?.state.seq ?? 0;
    if (!snapshotDue(seq, this.snapped, this.every)) return;
    const after = await this.read(this.snapped, snap?.state.hash);
    if (!after.ok) return; // a fork is reported by every read; a snapshot over it would hide it
    const next = nextSnapshot(snap, after.value);
    await writeAtomic(snapshotFile(this.dir), JSON.stringify(next));
    this.snapped = next.state.seq;
  }

  async read(afterSeq: number, hash?: string): Promise<Result<readonly LogLine[]>> {
    const { base, raws } = await this.log();
    return verifyLines(raws, afterSeq, hash, base);
  }
  /** Every line here, from the first one kept. */
  async all(): Promise<Result<readonly LogLine[]>> {
    const { base, raws } = await this.log();
    return verifyLines(raws, base, undefined, base);
  }
  async head(): Promise<Result<Head>> {
    const last = (await this.log()).raws.at(-1);
    return last === undefined ? ok(await this.start()) : headOf(last);
  }

  async catchup(): Promise<Result<Catchup>> {
    const snapshot = await this.readSnapshot();
    const lines = await this.read(snapshot?.state.seq ?? 0, snapshot?.state.hash);
    return lines.ok ? ok({ snapshot, lines: lines.value }) : lines;
  }

  /** Latest wins (a read place only forward), then a new documents stamp in the tail (under the lock, beside the appends that keep it). */
  async putDoc<K extends DocKind>(kind: K, name: string, doc: DocKinds[K]): Promise<void> {
    if (!replaces(await this.getDoc(kind, name), doc)) return;
    await writeAtomic(docFile(this.dir, kind, await fileKey(name)), JSON.stringify(doc));
    const r = await withLock(lockFile(this.dir), () => this.logged(async (_fh, head) => { if (head.ok) await this.writeTail(head.value, crypto.randomUUID()); }), this.lock);
    if (!r.ok) throw new Error(r.error);
  }

  private async readTail(): Promise<Tail | null> {
    const text = await readText(tailFile(this.dir));
    const t = text === null ? null : parseTail(text);
    return t?.ok ? t.value : null;
  }
  private async writeTail(head: Head, docs: string | undefined): Promise<void> {
    await writeAtomic(tailFile(this.dir), tailText({ ...head, at: this.now(), ...(docs !== undefined && { docs }) }));
  }
  async getDoc<K extends DocKind>(kind: K, name: string): Promise<DocKinds[K] | null> {
    return decoded(kind, await readText(docFile(this.dir, kind, await fileKey(name))));
  }
  async docs(): Promise<Docs> {
    const all = async <K extends DocKind>(kind: K): Promise<DocKinds[K][]> => {
      const names = await fs.readdir(docDir(this.dir, kind)).catch(() => []);
      const texts = await Promise.all(names.filter(n => n.endsWith('.json')).map(n => readText(`${docDir(this.dir, kind)}/${n}`)));
      return texts.flatMap(t => decoded(kind, t) ?? []);
    };
    const [presence, activity, focus, read] = await Promise.all([all('presence'), all('activity'), all('focus'), all('read')]);
    return { presence, activity, focus, read };
  }

  async putBlob(text: string): Promise<string> {
    const hash = await sha256(text);
    const file = blobFile(this.dir, hash);
    if ((await readText(file)) !== text) await writeAtomic(file, text);
    return hash;
  }
  async getBlob(hash: string): Promise<string | null> {
    if (!BLOB_HASH.test(hash)) return null;
    const text = await readText(blobFile(this.dir, hash));
    return text !== null && (await sha256(text)) === hash ? text : null;
  }

  private async readSnapshot(): Promise<Snapshot | null> {
    const text = await readText(snapshotFile(this.dir));
    const r = text === null ? null : parseSnapshot(text);
    return r?.ok ? r.value : null;
  }

  /**
   * The log's complete lines (a last one with no newline is still being written, or was torn), and the seq before the
   * first: 0 for a host's log, the host's snapshot's for a copy.
   */
  private async log(): Promise<{ base: number; raws: string[] }> {
    const raws = ((await readText(logFile(this.dir))) ?? '').split('\n');
    raws.pop();
    return { base: raws[0] === undefined ? (await this.start()).seq : headBefore(raws[0])?.seq ?? 0, raws };
  }
}

/** The last complete line before `size` and the offset just past its newline (0 and no line when there is none). */
async function lastLine(fh: FileHandle, size: number): Promise<{ last?: string; end: number }> {
  for (let len = Math.min(size, 65_536); ; len = Math.min(size, len * 4)) {
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const nl = buf.lastIndexOf(10);
    const start = nl > 0 ? buf.lastIndexOf(10, nl - 1) : -1;
    if (start >= 0 || len === size) {
      return nl < 0 ? { end: 0 } : { last: buf.toString('utf8', start + 1, nl), end: size - len + nl + 1 };
    }
  }
}

async function readText(file: string): Promise<string | null> {
  return fs.readFile(file, 'utf8').catch(() => null);
}
function decoded<K extends DocKind>(kind: K, text: string | null): DocKinds[K] | null {
  const r = text === null ? null : parseDoc(kind, text);
  return r?.ok ? r.value : null;
}
