// What the daemon does with each request: one chain per room, the host's checks, dedupe, the plan and task rules applied.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { RoomRequest as Request } from '../../core/api.js';
import { HANDOFF_MS, decodePointer, sessionFile } from '../../core/api.js';
import type { Kind } from '../../core/entries.js';
import { openFsStore } from '../../store/fs-store.js';
import { fileKey, roomDir } from '../../home.js';
import { NO_LINKS, Rooms } from './rooms.js';
import { RETAIN_MS } from '../../store/retention.js';
import { HELD_MS } from './held.js';
import { SNAPSHOT_EVERY } from '../../core/fold.js';
import { home, joined, post, until } from '../../test/support/daemon.js';
import { must } from '../../test/support/must.js';

const BOB = { code: 'vole-0001', name: 'bob', title: 'bob.vole-0001', leave: '7d9c2a1e-4b3f-4c5d-8e6f-0a1b2c3d4e5f' };
const rooms = (h: string): Rooms => new Rooms({ home: h, now: () => 5, machine: 'm', idleMs: 60_000, random: Math.random });
async function kinds(h: string, code: string): Promise<Kind[]> {
  const s = await openFsStore({ home: h, code });
  assert.ok(s.ok);
  const lines = await s.value.read(0);
  assert.ok(lines.ok);
  return lines.value.map(l => l.entry.kind);
}
/** Joins each name to the room. */
async function room(r: Rooms, code: string, ...names: string[]): Promise<void> {
  for (const n of names) assert.ok((await r.handle({ op: 'append', code, draft: joined(n) })).ok);
}
/** Session `id` joins `p`'s room (made first) as `p`'s name: what the join answers. */
async function joinAs(r: Rooms, id: string, p: { code: string; name: string; leave: string }): Promise<unknown> {
  await room(r, p.code, p.name);
  return okv(r, { op: 'join', id, cwd: `/work/${id}`, name: p.name, code: p.code, leave: p.leave });
}
async function okv(r: Rooms, req: Request): Promise<unknown> {
  const a = await r.handle(req);
  assert.ok(a.ok, a.ok ? '' : a.error);
  return a.value;
}

test('a cold room\'s concurrent first appends share one room: no join lost, the lock never contended', async t => {
  const h = await home();
  const r = rooms(h);
  const open = fs.open.bind(fs);
  let takes = 0;
  t.mock.method(fs, 'open', (...a: Parameters<typeof fs.open>) => {
    if (String(a[0]).endsWith('log.lock') && a[1] === 'wx') takes++;
    return open(...a);
  });
  const names = Array.from({ length: 8 }, (_, i) => `m${i}`);
  const js = await Promise.all(names.map(n => r.handle({ op: 'append', code: 'C', draft: joined(n) })));
  assert.ok(js.every(x => x.ok));
  const ps = await Promise.all(names.map(n => r.handle({ op: 'append', code: 'C', draft: post(n, 'hi') })));
  assert.deepEqual(ps.filter(x => !x.ok), [], 'every join is in the room\'s state');
  assert.equal(takes, 16, 'each append took the lock at its first try');
});

test('a retried append (same id) answers the first seq and hash and writes nothing, after a restart too (R36)', async () => {
  const h = await home();
  const r = rooms(h);
  await room(r, 'D', 'alice');
  const draft = post('alice', 'hi', randomUUID());
  const first = await r.handle({ op: 'append', code: 'D', draft });
  assert.ok(first.ok);
  assert.deepEqual(await r.handle({ op: 'append', code: 'D', draft }), first);
  assert.deepEqual(await rooms(h).handle({ op: 'append', code: 'D', draft }), first, 'rebuilt from the log when the room opens');
  assert.deepEqual(await kinds(h, 'D'), ['joined', 'post']);
  const store = await openFsStore({ home: h, code: 'D' });
  assert.ok(store.ok);
  const lines = await store.value.read(0);
  assert.equal(lines.ok && lines.value[1]?.entry.id, draft.id, 'the entry keeps the caller\'s id');
});

test('a call sent again under its id lands once, after a snapshot and a restart too: a kept task or plan act (R36, R32)', async () => {
  const h = await home();
  const r = rooms(h);
  await room(r, 'K', 'alice', 'bob');
  const id = randomUUID();
  const add = { op: 'task', code: 'K', from: 'bob', act: 'add', title: 'invoices' } as const;
  const first = await r.handle(add, { machine: 'mb', id });
  assert.ok(first.ok);
  assert.deepEqual(await r.handle(add, { machine: 'mb', id }), first);
  for (let i = 0; i < SNAPSHOT_EVERY + 5; i++) await okv(r, { op: 'append', code: 'K', draft: post('alice', `n${i}`) });
  assert.deepEqual(await rooms(h).handle(add, { machine: 'mb', id }), first, 'known from the log\'s last lines, not only the snapshot\'s');
  assert.equal((await kinds(h, 'K')).filter(k => k === 'task').length, 1);
  assert.ok((await r.handle(add, { machine: 'mb', id: randomUUID() })).ok, 'another call is another task');
});

test('the host refuses its own kinds (plan acts come only through the plan op), a stranger\'s line and document, and a write its caller may not make (R35, R37)', async () => {
  const h = await home();
  const r = rooms(h);
  await room(r, 'R', 'alice');
  const base = { from: 'alice', name: 'p', version: 1 };
  const own = [
    { ...base, kind: 'decision', by: 'system', agreed: ['alice'], changes: [] },
    { ...base, kind: 'plan_ask', by: 'claude', people: ['alice'] },
    { ...base, kind: 'plan_answer', by: 'person', answer: 'agree' },
    { ...base, kind: 'plan_sent', by: 'person', files: [] },
    { ...base, kind: 'plan_accept', by: 'person', answer: 'accept' },
  ] as const;
  for (const draft of own) {
    const a = await r.handle({ op: 'append', code: 'R', draft: { ...draft, id: randomUUID() } });
    assert.ok(!a.ok && a.error === `a ${draft.kind} entry is the host's to write; nothing was written`, draft.kind);
  }
  const r2 = await r.handle({ op: 'append', code: 'R', draft: post('mallory', 'hi') });
  assert.ok(!r2.ok && /mallory is not in R/.test(r2.error));
  // a person's own post only for a session of theirs here, and a link writes no system entry but its member's joined
  const said = post('alice', 'from the person', randomUUID(), 'person');
  assert.ok(!(await r.handle({ op: 'append', code: 'R', draft: said })).ok, 'no session of alice\'s here');
  const sys = await r.handle({ op: 'append', code: 'R', draft: { kind: 'finding', id: randomUUID(), from: 'alice', by: 'system', text: 'x' } }, { machine: 'mB' });
  assert.ok(!sys.ok && /another machine can't write a finding as the system/.test(sys.error));
  await okv(r, { op: 'ping', session: 's-alice', code: 'R', name: 'alice' });
  await okv(r, { op: 'append', code: 'R', draft: said });
  const r3 = await r.handle({ op: 'put_doc', code: 'R', kind: 'presence', name: 'bob', doc: { name: 'bob', state: 'idle', at: 1 } });
  assert.ok(!r3.ok && /bob is not in R/.test(r3.error));
  assert.equal(await okv(r, { op: 'put_doc', code: 'R', kind: 'presence', name: 'alice', doc: { name: 'alice', state: 'idle', at: 1 } }), null);
  assert.deepEqual(await kinds(h, 'R'), ['joined', 'post']);
});

test('plans: CAS on base, a stale edit names the latest, and the last answer decides and makes owned tasks (R17, R20)', async () => {
  const h = await home();
  const r = rooms(h);
  await room(r, 'P', 'alice', 'bob');
  const text = '# paging\n- @bob the HTTP handler\n';
  assert.partialDeepStrictEqual(await okv(r, { op: 'plan', code: 'P', from: 'alice', act: 'edit', name: 'paging', base: 0, text }), { latest: { version: 1 } });
  const stale = await okv(r, { op: 'plan', code: 'P', from: 'bob', act: 'edit', name: 'paging', base: 0, text: 'mine' });
  assert.partialDeepStrictEqual(stale, { latest: { version: 1 } });
  assert.match(JSON.stringify(stale), /"refused":"Plan paging was not stored: it is at v1, not v0/);
  assert.equal((await fs.readdir(`${roomDir(h, await fileKey('P'))}/plans`)).length, 1, 'the refused edit stored no text');
  await okv(r, { op: 'plan', code: 'P', from: 'alice', act: 'ask', name: 'paging', version: 1, people: ['bob'], by: 'person', asker: 'tag-of-session' });
  await okv(r, { op: 'plan', code: 'P', from: 'bob', act: 'answer', name: 'paging', version: 1, answer: 'agree' });
  assert.deepEqual(await kinds(h, 'P'), ['joined', 'joined', 'plan', 'plan_ask', 'plan_answer', 'decision', 'task']);
  const s = await openFsStore({ home: h, code: 'P' });
  assert.ok(s.ok);
  const lines = await s.value.read(0);
  const task = lines.ok ? lines.value.at(-1)?.entry : undefined;
  // the asking session's tag reaches the log, so that session alone waits on the answer (R21a)
  assert.partialDeepStrictEqual(lines.ok ? lines.value[3]?.entry : undefined, { kind: 'plan_ask', asker: 'tag-of-session' });
  assert.partialDeepStrictEqual(task, { kind: 'task', task: { n: 1, title: 'the HTTP handler', status: 'claimed', owner: 'bob' } });
  const strange = await r.handle({ op: 'plan', code: 'P', from: 'mallory', act: 'ask', name: 'paging', version: 1, people: ['bob'], by: 'claude' });
  assert.ok(!strange.ok && /mallory is not in P/.test(strange.error));
});

test('a kick decides a plan whose only missing answer was the kicked member\'s', async () => {
  const h = await home();
  const r = rooms(h);
  await room(r, 'K', 'alice', 'bob', 'carol');
  await okv(r, { op: 'plan', code: 'K', from: 'alice', act: 'edit', name: 'p', base: 0, text: '# p' });
  await okv(r, { op: 'plan', code: 'K', from: 'alice', act: 'ask', name: 'p', version: 1, people: ['bob', 'carol'], by: 'claude' });
  await okv(r, { op: 'plan', code: 'K', from: 'bob', act: 'answer', name: 'p', version: 1, answer: 'agree' });
  assert.ok(!(await kinds(h, 'K')).includes('decision'));
  assert.ok((await r.write('K', [{ kind: 'kick', from: 'alice', by: 'system', name: 'carol' }])).ok);
  assert.deepEqual((await kinds(h, 'K')).slice(-2), ['kick', 'decision']);
});

test('tasks: add answers its number; claim, a refused claim, done; a stranger refused', async () => {
  const h = await home();
  const r = rooms(h);
  await room(r, 'T', 'alice', 'bob');
  assert.partialDeepStrictEqual(await okv(r, { op: 'task', code: 'T', from: 'alice', act: 'add', title: 'the store' }), { n: 1 });
  assert.partialDeepStrictEqual(await okv(r, { op: 'task', code: 'T', from: 'bob', act: 'claim', n: 1 }), { n: 1 });
  const taken = await r.handle({ op: 'task', code: 'T', from: 'alice', act: 'claim', n: 1 });
  assert.ok(!taken.ok && /bob has it/.test(taken.error));
  await okv(r, { op: 'task', code: 'T', from: 'bob', act: 'done', n: 1, note: 'shipped' });
  const stranger = await r.handle({ op: 'task', code: 'T', from: 'mallory', act: 'add', title: 'x' });
  assert.ok(!stranger.ok && /mallory is not in T/.test(stranger.error));
  assert.deepEqual(await kinds(h, 'T'), ['joined', 'joined', 'task', 'task', 'task']);
});

test('session writes the pointer the module reads (0600) with its title, retire removes it, a write sweeps day-old ones', async () => {
  const h = await home();
  const r = rooms(h);
  const old = sessionFile(h, 'gone');
  await fs.mkdir(`${h}/sessions`, { recursive: true });
  for (const id of ['gone', 'quiet']) await fs.writeFile(sessionFile(h, id), '{"code":"R","name":"x"}');
  const day = new Date(Date.now() - 25 * 3600_000);
  for (const id of ['gone', 'quiet']) await fs.utimes(sessionFile(h, id), day, day);
  const live = new Rooms({ home: h, now: Date.now, machine: 'm', idleMs: 60_000, random: Math.random });
  await okv(live, { op: 'ping', session: 'quiet' }); // still pinging: its pointer is kept fresh
  await sleep(50);
  assert.deepEqual(await joinAs(live, 's1', BOB), { code: BOB.code, title: BOB.title, opened: false, others: [] });
  const file = sessionFile(h, 's1');
  assert.deepEqual(decodePointer(await fs.readFile(file, 'utf8')), BOB);
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  await assert.rejects(fs.access(old), 'a pointer nobody pinged for a day is swept');
  await fs.access(sessionFile(h, 'quiet'));
  await okv(r, { op: 'retire', id: 's1' });
  await assert.rejects(fs.access(file));
  assert.equal(await okv(r, { op: 'retire', id: 's1' }), null, 'ending twice is fine');
});

test('handoff moves a pointer aside for the next session in the cwd; claim takes it once, and only while fresh', async () => {
  const h = await home();
  let now = 1_000;
  const r = new Rooms({ home: h, now: () => now, machine: 'm', idleMs: 60_000, random: Math.random });
  await joinAs(r, 'old', BOB);
  assert.equal(await okv(r, { op: 'handoff', id: 'old', cwd: '/work/api' }), null);
  await assert.rejects(fs.access(sessionFile(h, 'old')));
  assert.deepEqual(await okv(r, { op: 'claim', id: 'new', cwd: '/work/web' }), { pointer: null }, 'another cwd claims nothing');
  assert.deepEqual(await okv(r, { op: 'claim', id: 'new', cwd: '/work/api' }), { pointer: BOB });
  assert.deepEqual(decodePointer(await fs.readFile(sessionFile(h, 'new'), 'utf8')), BOB);
  assert.deepEqual(await okv(r, { op: 'claim', id: 'third', cwd: '/work/api' }), { pointer: null }, 'taken once');
  await okv(r, { op: 'handoff', id: 'new', cwd: '/work/api' });
  now += HANDOFF_MS + 1;
  assert.deepEqual(await okv(r, { op: 'claim', id: 'late', cwd: '/work/api' }), { pointer: null }, 'a stale handoff is dropped');
  assert.equal(await okv(r, { op: 'handoff', id: 'nobody', cwd: '/work/api' }), null, 'a session in no room hands nothing on');
  assert.deepEqual(await okv(r, { op: 'claim', id: 'late', cwd: '/work/api' }), { pointer: null });
});

test('handoffs in one cwd are a list: two pending are both kept, and claims take the oldest first', async () => {
  const h = await home();
  const r = new Rooms({ home: h, now: () => 1_000, machine: 'm', idleMs: 60_000, random: Math.random });
  const ALICE = { ...BOB, name: 'alice', title: 'alice.vole-0001', leave: '8e9c2a1e-4b3f-4c5d-8e6f-0a1b2c3d4e5f' };
  await joinAs(r, 'one', BOB);
  await joinAs(r, 'two', ALICE);
  await okv(r, { op: 'handoff', id: 'one', cwd: '/w' });
  await okv(r, { op: 'handoff', id: 'two', cwd: '/w' });
  assert.deepEqual(await okv(r, { op: 'claim', id: 'a', cwd: '/w' }), { pointer: BOB });
  assert.deepEqual(await okv(r, { op: 'claim', id: 'b', cwd: '/w' }), { pointer: ALICE });
  assert.deepEqual(await okv(r, { op: 'claim', id: 'c', cwd: '/w' }), { pointer: null });
});

test('a handoff and a claim sent together run in order on the cwd\'s chain: the claim gets it', async () => {
  const h = await home();
  const r = new Rooms({ home: h, now: () => 1_000, machine: 'm', idleMs: 60_000, random: Math.random });
  await joinAs(r, 'one', BOB);
  const [, claimed] = await Promise.all([r.handle({ op: 'handoff', id: 'one', cwd: '/w' }), r.handle({ op: 'claim', id: 'two', cwd: '/w' })]);
  assert.ok(claimed.ok);
  assert.deepEqual(claimed.value, { pointer: BOB });
});

test('a joined for a member who is here, or a left for one who isn\'t, writes nothing', async () => {
  const h = await home();
  const r = rooms(h);
  await room(r, 'J', 'ann');
  await okv(r, { op: 'append', code: 'J', draft: joined('ann') });
  await okv(r, { op: 'append', code: 'J', draft: { kind: 'left', from: 'ann', by: 'system', id: randomUUID() } });
  await okv(r, { op: 'append', code: 'J', draft: { kind: 'left', from: 'ann', by: 'system', id: randomUUID() } });
  assert.deepEqual(await kinds(h, 'J'), ['joined', 'left']);
});

test('messages go to inboxes by session and room, never the log, and are taken once (R6)', async () => {
  const h = await home();
  const r = rooms(h);
  await okv(r, { op: 'ping', session: 's-bob', code: 'R1', name: 'bob' });
  await okv(r, { op: 'ping', session: 's-bob', code: 'R2', name: 'bob' });
  await okv(r, { op: 'message', code: 'R1', to: 'bob', from: 'alice', text: 'which port?' });
  await okv(r, { op: 'message', code: 'R2', to: 'bob', from: 'carol', text: 'paging?' });
  const nobody = await r.handle({ op: 'message', code: 'R1', to: 'carol', from: 'alice', text: 'hi' });
  assert.ok(!nobody.ok && /carol has no session in R1 now/.test(nobody.error));
  assert.partialDeepStrictEqual(await okv(r, { op: 'inbox', session: 's-bob' }), {
    messages: [{ code: 'R1', from: 'alice', text: 'which port?' }, { code: 'R2', from: 'carol', text: 'paging?' }],
  });
  assert.deepEqual(await okv(r, { op: 'inbox', session: 's-bob' }), { messages: [] });
  await assert.rejects(fs.access(`${h}/rooms`), 'nothing was written');
});

test('a message to a member with no session is held, taken by their next session here, and one held two weeks is told to its sender (R6)', async () => {
  const h = await home();
  let now = 5;
  const r = new Rooms({ home: h, now: () => now, machine: 'm', idleMs: 60_000, random: Math.random });
  await room(r, 'H', 'alice', 'bob', 'carol');
  await okv(r, { op: 'ping', session: 's-alice', code: 'H', name: 'alice' });
  await okv(r, { op: 'put_doc', code: 'H', kind: 'presence', name: 'bob', doc: { name: 'bob', state: 'idle', at: 1 } }); // bob has been here
  assert.deepEqual(await okv(r, { op: 'message', code: 'H', to: 'bob', from: 'alice', text: 'which port?' }), { held: true });
  assert.deepEqual(await okv(r, { op: 'message', code: 'H', to: 'carol', from: 'alice', text: 'still there?' }), { held: true });
  assert.ok(!(await fs.readFile(`${roomDir(h, await fileKey('H'))}/log.jsonl`, 'utf8')).includes('which port'), 'never in the log');
  now += 1000;
  await okv(r, { op: 'ping', session: 's-bob', code: 'H', name: 'bob' });
  const got = await until('bob\'s message', async () => { const m = await okv(r, { op: 'inbox', session: 's-bob' }); return JSON.stringify(m).includes('which port') ? m : null; });
  assert.deepEqual(got, { messages: [{ code: 'H', from: 'alice', text: 'which port?', at: 5 }] });
  now += HELD_MS;
  await okv(r, { op: 'ping', session: 's-alice', code: 'H', name: 'alice' }); // a sweep: carol's is two weeks old
  const told = await until('the line for alice', async () => { const p = await okv(r, { op: 'ping', session: 's-alice', code: 'H', name: 'alice' }); return JSON.stringify(p).includes('told') ? p : null; });
  assert.deepEqual(told, { notes: [], told: ['your Claude\'s message to carol in H wasn\'t delivered: they weren\'t back within 14 days'] });
  await okv(r, { op: 'ping', session: 's-carol', code: 'H', name: 'carol' });
  await r.drain();
  assert.deepEqual(await okv(r, { op: 'inbox', session: 's-carol' }), { messages: [] });
});

test('status counts live sessions, names the Claude Code versions their pings told it once each, and says whether one ever pinged (C1)', async () => {
  const h = await home();
  const r = rooms(h);
  await okv(r, { op: 'ping', session: 's-a', cc: '2.1.330' });
  await okv(r, { op: 'ping', session: 's-b', cc: '2.1.331' });
  await okv(r, { op: 'ping', session: 's-c', cc: '2.1.330' });
  await okv(r, { op: 'ping', session: 's-d' });
  assert.partialDeepStrictEqual(await okv(r, { op: 'status' }), { sessions: 4, cc: ['2.1.330', '2.1.331'] });
  assert.partialDeepStrictEqual(await okv(r, { op: 'status', session: 's-d' }), { pinged: true });
  assert.partialDeepStrictEqual(await okv(rooms(h), { op: 'status', session: 's-d' }), { pinged: true }, 'and after the daemon restarts');
  assert.partialDeepStrictEqual(await okv(r, { op: 'status', session: 's-off' }), { pinged: false }, 'a session whose module is off');
});

for (const code of ['EROFS', 'EACCES']) {
  test(`status says the home can't be written (${code}), and a ping whose marker it refuses fails (C1)`, async t => {
    const h = await home();
    const r = rooms(h);
    if (code === 'EROFS') {
      const open = fs.open.bind(fs);
      t.mock.method(fs, 'open', (...a: Parameters<typeof fs.open>) => (a[1] === 'wx' ? Promise.reject(Object.assign(new Error(code), { code })) : open(...a)));
    } else {
      await fs.chmod(h, 0o500);
      t.after(() => fs.chmod(h, 0o700));
    }
    assert.partialDeepStrictEqual(await okv(r, { op: 'status' }), { unwritable: code });
    await assert.rejects(r.handle({ op: 'ping', session: 's-a' }), { code });
  });
}

test('the sweep deletes a room or copy nobody has used for 30 days and no pointer or fresh handoff holds, with its link; the next ping says so once (R3)', async () => {
  const h = await home();
  let now = 1_000;
  const forgot: string[] = [];
  const r = new Rooms({ home: h, now: () => now, machine: 'm', idleMs: 60_000, random: Math.random });
  r.links = { ...NO_LINKS, forget: code => { forgot.push(code); return Promise.resolve(); } };
  const [OLD, MOVED] = ['vole-0002', 'vole-0003'].map(code => ({ ...BOB, code, title: `bob.${code}` }));
  await joinAs(r, 'held', BOB);
  await joinAs(r, 'gone', must(OLD, 'old'));
  await joinAs(r, 'moving', must(MOVED, 'moved'));
  await okv(r, { op: 'retire', id: 'gone' });
  now += RETAIN_MS + 1;
  await okv(r, { op: 'handoff', id: 'moving', cwd: '/w' });
  await r.sweep();
  const there = (code: string): Promise<boolean> => fs.access(roomDir(h, code)).then(() => true, () => false);
  assert.deepEqual(await Promise.all([BOB.code, 'vole-0002', 'vole-0003'].map(there)), [true, false, true], 'held by a pointer, deleted, held by a handoff');
  assert.deepEqual(await okv(r, { op: 'ping', session: 's' }), { notes: ['sub-human: deleted room vole-0002: nobody had been in it for 30 days'] });
  assert.deepEqual(forgot, ['vole-0002'], 'a copy\'s link goes with it');
  assert.equal(await okv(r, { op: 'ping', session: 's' }), null, 'told once');
  await okv(r, { op: 'retire', id: 'held' }); // its presence goes away now: the room was used today
  await r.sweep();
  assert.ok(await there(BOB.code));
});
