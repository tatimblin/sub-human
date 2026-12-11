// A room's held messages, on its host (R6): a Claude's message to a member with no session, kept in `held.json` in the
// room's folder until a session of theirs takes it, for up to HELD_MS. Never in the log, the documents or a snapshot,
// so no copy holds one. For each of the member's machines that comes over a link, the text is sealed to that
// machine's key (net/seal.ts); in the clear only for a member who has been in the room on the host's own machine.
import * as v from '../../vendor/valibot.mjs';
import { parseJson } from '../../core/schema.js';
import { writeAtomic } from '../../store/atomic.js';
import fs from 'node:fs/promises';

export const HELD_MS: number = 14 * 24 * 3600_000;
/** Messages held per member; the oldest go first. */
const HELD_MAX = 100;

/** `text` for a session on the host's machine, `sealed` by link key for each machine that comes over a link. */
export interface HeldMessage {
  readonly id: string; readonly to: string; readonly from: string; readonly at: number;
  readonly text?: string; readonly sealed?: Readonly<Record<string, string>>;
}
const held: v.GenericSchema<unknown, HeldMessage> = v.object({
  id: v.string(), to: v.string(), from: v.string(), at: v.number(),
  text: v.exactOptional(v.string()), sealed: v.exactOptional(v.record(v.string(), v.string())),
});

export class Held {
  private readonly file: string;
  private list: HeldMessage[] | null = null;
  constructor(room: string) { this.file = `${room}/held.json`; }

  async all(): Promise<readonly HeldMessage[]> {
    this.list ??= await fs.readFile(this.file, 'utf8').then(t => { const r = parseJson(v.array(held), t); return r.ok ? r.value : []; }, () => []);
    return this.list;
  }
  async add(m: HeldMessage): Promise<void> {
    const mine = (await this.all()).filter(x => x.to === m.to);
    const over = new Set(mine.slice(0, Math.max(0, mine.length + 1 - HELD_MAX)).map(x => x.id));
    await this.save([...(await this.all()).filter(x => !over.has(x.id)), m]);
  }
  async remove(ids: readonly string[]): Promise<void> {
    if (ids.length) await this.save((await this.all()).filter(x => !ids.includes(x.id)));
  }
  /** Removes and answers the messages held HELD_MS or longer. */
  async expire(now: number): Promise<HeldMessage[]> {
    const old = (await this.all()).filter(x => now - x.at >= HELD_MS);
    await this.remove(old.map(x => x.id));
    return old;
  }
  private async save(list: HeldMessage[]): Promise<void> {
    this.list = list;
    if (list.length) await writeAtomic(this.file, JSON.stringify(list));
    else await fs.rm(this.file, { force: true });
  }
}
