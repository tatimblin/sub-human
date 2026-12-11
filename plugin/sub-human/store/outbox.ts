// A link's kept writes on disk (core/outbox.ts, R32): one file each in the room's folder, `outbox/<n>.json`, `n`
// counting up so a read keeps their order; written atomically, removed once the write ends. The folder goes with the
// room's. A file that doesn't read as a kept write is skipped, and left for whoever looks.
import fs from 'node:fs/promises';
import * as v from '../vendor/valibot.mjs';
import { decodeRequest } from '../core/api.js';
import { parseJson } from '../core/schema.js';
import type { Kept } from '../core/outbox.js';
import { keepable } from '../core/outbox.js';
import { writeAtomic } from './atomic.js';

const file = v.object({ id: v.pipe(v.string(), v.minLength(1)), at: v.number(), req: v.unknown() });

export class Outbox {
  private readonly dir: string;
  private readonly files = new Map<string, string>();
  private next = 0;
  constructor(room: string) { this.dir = `${room}/outbox`; }

  /** The kept writes, oldest first. */
  async load(): Promise<Kept[]> {
    const names = (await fs.readdir(this.dir).catch(() => [])).filter(n => /^\d+\.json$/.test(n)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    const out: Kept[] = [];
    for (const n of names) {
      this.next = Math.max(this.next, parseInt(n, 10) + 1);
      const raw = parseJson(file, await fs.readFile(`${this.dir}/${n}`, 'utf8').catch(() => ''));
      const req = raw.ok ? decodeRequest(raw.value.req) : null;
      if (!raw.ok || !req?.ok || !keepable(req.value)) continue;
      this.files.set(raw.value.id, n);
      out.push({ id: raw.value.id, at: raw.value.at, req: req.value });
    }
    return out;
  }

  async put(k: Kept): Promise<void> {
    const n = `${this.next++}.json`;
    this.files.set(k.id, n);
    await writeAtomic(`${this.dir}/${n}`, JSON.stringify(k));
  }

  async drop(id: string): Promise<void> {
    const n = this.files.get(id);
    this.files.delete(id);
    if (n !== undefined) await fs.rm(`${this.dir}/${n}`, { force: true });
  }
}
