// A room hosted on another machine, kept here (ARCHITECTURE §4, R28, R36): the same files as the host's FsStore, so
// readers here read them alike, but the log starts at the host's snapshot rather than seq 1, and only the host places a
// line. The link hands in what the host sends (reset, extend, the host's documents and plan text); every write goes
// to the host through `up`, and an append answers once the host's line has come back here. FsStore reads and writes the
// files, so a copy gets the host's lock, fsync, snapshots and tail file.
import type { DocKind, DocKinds, Docs, LogLine, Snapshot, StoreDraft } from '../core/entries.js';
import type { Result } from '../core/result.js';
import { err, ok } from '../core/result.js';
import { FsStore } from './fs-store.js';
import type { Catchup, Head, RoomStore } from './store.js';
import { lineHash } from './store.js';

/** The host, as the link reaches it. append resolves once the host's line for the draft has been extended here. */
export interface Upstream {
  append(draft: StoreDraft): Promise<Result<null>>;
  putDoc<K extends DocKind>(kind: K, name: string, doc: DocKinds[K]): Promise<void>;
  putBlob(text: string, hash: string): Promise<void>;
}

export class MirrorStore implements RoomStore {
  private readonly up: Upstream;
  /** The copy's files, read and written as the host's own. */
  private readonly files: FsStore;

  constructor(dir: string, up: Upstream, o: { every?: number; now?: () => number } = {}) {
    this.up = up;
    this.files = new FsStore(dir, o);
  }

  async append(draft: StoreDraft): Promise<Result<LogLine>> {
    const sent = await this.up.append(draft);
    return sent.ok ? this.find(draft.id) : sent;
  }

  /** The line of the entry with this id, once the host's line is here. */
  async find(id: string): Promise<Result<LogLine>> {
    const all = await this.files.all();
    const line = all.ok ? all.value.findLast(l => l.entry.id === id) : undefined;
    return line ? ok(line) : err('the host took the entry, but its line is not here yet');
  }

  read(afterSeq: number, hash?: string): Promise<Result<readonly LogLine[]>> { return this.files.read(afterSeq, hash); }
  head(): Promise<Result<Head>> { return this.files.head(); }
  catchup(): Promise<Result<Catchup>> { return this.files.catchup(); }

  /** Written here at once (latest wins) and sent on; the link sends the member's own again on reconnect. */
  async putDoc<K extends DocKind>(kind: K, name: string, doc: DocKinds[K]): Promise<void> {
    await this.files.putDoc(kind, name, doc);
    await this.up.putDoc(kind, name, doc);
  }
  getDoc<K extends DocKind>(kind: K, name: string): Promise<DocKinds[K] | null> { return this.files.getDoc(kind, name); }
  docs(): Promise<Docs> { return this.files.docs(); }
  async putBlob(text: string): Promise<string> {
    const hash = await this.files.putBlob(text);
    await this.up.putBlob(text, hash);
    return hash;
  }
  getBlob(hash: string): Promise<string | null> { return this.files.getBlob(hash); }

  // What the host sends.

  /** The copy discarded for the host's snapshot (a joiner, or a fork): the lines after it follow with extend. */
  reset(snap: Snapshot): Promise<void> { return this.files.reset(snap); }

  /** The host's lines after the head here; a line that doesn't chain on is a fork, and nothing is kept. */
  async extend(lines: readonly LogLine[]): Promise<Result<null>> {
    if (!lines.length) return ok(null);
    return this.files.write(async at => {
      let head = at;
      const texts: string[] = [];
      for (const { entry, hash } of lines) {
        const text = JSON.stringify(entry);
        if (entry.seq !== head.seq + 1 || entry.prev !== head.hash || (await lineHash(text)) !== hash) {
          return err(`fork: the host's line ${entry.seq} does not follow this copy's ${head.seq}`);
        }
        texts.push(text);
        head = { seq: entry.seq, hash };
      }
      return ok({ lines: texts, head, value: null });
    });
  }

  /** A document of another member, or plan text, as the host has it. */
  hostDoc<K extends DocKind>(kind: K, name: string, doc: DocKinds[K]): Promise<void> { return this.files.putDoc(kind, name, doc); }
  hostBlob(text: string): Promise<string> { return this.files.putBlob(text); }
}
