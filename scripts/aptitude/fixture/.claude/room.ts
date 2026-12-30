// SessionStart: puts this session in room heron-4207 as sam, with ann and bob there, in a home made fresh each time.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { daemonFor } from '../.sub-human/commands/daemon.js';
import { call } from '../.sub-human/net/daemon/client.js';
import { openFsStore } from '../.sub-human/store/fs-store.js';

const HOME = '/tmp/sub-human-aptitude'; // short, for the socket's path; settings.json gives the session the same one
const CODE = 'heron-4207';
if (process.env.SUB_HUMAN_HOME !== HOME) throw new Error(`SUB_HUMAN_HOME is not ${HOME}`);
const parse: (json: string) => { session_id: string, cwd: string } = JSON.parse;
const { session_id, cwd } = parse(fs.readFileSync(0, 'utf8'));
const up = async (): Promise<number | null> => { const s = await call(HOME, { op: 'status' }, 500); return s.ok ? s.value.pid : null; };

const old = await up(); // the last run's daemon, which still holds that run's room
if (old !== null) process.kill(old);
for (let n = 0; n < 100 && (await up()) !== null; n++) await new Promise(done => { setTimeout(done, 50); });
fs.rmSync(HOME, { recursive: true, force: true });
fs.mkdirSync(HOME, { mode: 0o700 });

const store = await openFsStore({ home: HOME, code: CODE });
if (!store.ok) throw new Error(store.error);
const first = await store.value.append({ kind: 'joined', from: 'ann', by: 'system', id: randomUUID(), at: Date.now(), machine: 'ann-laptop' });
if (!first.ok) throw new Error(first.error);
const daemon = daemonFor(HOME);
for (const [id, name] of [[randomUUID(), 'ann'], [randomUUID(), 'bob'], [session_id, 'sam']] as const) {
  const r = await daemon.join({ id, cwd, name, leave: randomUUID(), code: CODE });
  if (!r.ok) throw new Error(r.error);
}
