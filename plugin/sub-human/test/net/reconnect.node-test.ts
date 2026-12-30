// A link that drops and comes back, on a fake clock (R32, R36): what a member writes meanwhile is kept on their machine
// and lands once, in order, under its ids; a kept write the host refuses, or that waited a week, is one line for its
// author; a fork is found and the copy resynced.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { Duplex } from 'node:stream';
import { MirrorStore } from '../../store/mirror-store.js';
import { openFsStore } from '../../store/fs-store.js';
import { fileKey, logFile, roomDir } from '../../home.js';
import type { Clock } from '../../net/link.js';
import { pipe } from '../../net/pathways/pipe.js';
import { KEEP_MS } from '../../core/outbox.js';
import { CODE, joinBob, linkIs, twoHomes } from '../support/two-homes.js';
import type { Homes } from '../support/two-homes.js';
import { joined, post, until } from '../support/daemon.js';

/** Timers that fire only when the test moves the clock. */
function fakeClock(): Clock & { advance(ms: number): void } {
  let now = 1_000_000;
  const timers = new Set<{ at: number; fn: () => void }>();
  return {
    now: () => now,
    after: (ms, fn) => { const t = { at: now + ms, fn }; timers.add(t); return () => { timers.delete(t); }; },
    advance(ms) {
      now += ms;
      for (const t of [...timers].sort((a, b) => a.at - b.at)) if (t.at <= now && timers.delete(t)) t.fn();
    },
  };
}
const timings = { retryMs: 1000, retryMaxMs: 4000, dialMs: 5000, pingMs: 0, pongMs: 5000, tickMs: 60_000, awakeMs: 60_000 };

interface Rig { h: Homes; clock: ReturnType<typeof fakeClock>; cut: () => void; block: (b: boolean) => void }
async function setup(t: Parameters<typeof twoHomes>[0]): Promise<Rig> {
  const clock = fakeClock();
  const streams: Duplex[] = [];
  let blocked = false;
  const h = await twoHomes(t, {
    joinOpts: { clock, timings },
    dial: net => {
      const d = pipe((s, src) => { net.accept(s, src); });
      return async (via, code) => { if (blocked) throw new Error('no network'); const s = await d(via, code); streams.push(s); return s; };
    },
  });
  await joinBob(h);
  await h.joiner.ok({ op: 'append', code: CODE, draft: joined('bob') });
  return { h, clock, cut: () => { for (const s of streams.splice(0)) s.destroy(); }, block: b => { blocked = b; } };
}
/** The lines the daemon gave the person at their sessions' pings since the last call. */
async function told(h: Homes): Promise<string[]> {
  const r = await h.joiner.ok({ op: 'ping', session: 'sb', code: CODE, name: 'bob' });
  return [...(r?.told ?? [])];
}

async function hostPosts(h: Homes): Promise<string[]> {
  const s = await openFsStore({ home: h.host.home, code: CODE });
  assert.ok(s.ok);
  const r = await s.value.read(0);
  assert.ok(r.ok);
  return r.value.flatMap(l => (l.entry.kind === 'post' ? [l.entry.text] : []));
}

test('offline: a post, a finding and task acts are kept, then land once, in order, under their ids; one the host already had is not doubled (R32, R36)', async t => {
  const { h, clock, cut } = await setup(t);
  await h.host.ok({ op: 'task', code: CODE, from: 'alice', act: 'add', title: 'pdf' });
  cut();
  await linkIs(h, 'offline');
  const id = randomUUID();
  const kept = { seq: 0, hash: '' };
  assert.deepEqual(await h.joiner.ok({ op: 'append', code: CODE, draft: post('bob', 'while away', id, 'person') }), kept);
  assert.deepEqual(await h.joiner.ok({ op: 'append', code: CODE, draft: post('bob', 'while away', id, 'person') }), kept, 'the same post again: kept once');
  assert.deepEqual(await h.joiner.ok({ op: 'append', code: CODE, draft: { kind: 'finding', id: randomUUID(), from: 'bob', by: 'claude', text: 'cents, not floats' } }), kept);
  assert.deepEqual(await h.joiner.ok({ op: 'task', code: CODE, from: 'bob', act: 'add', title: 'refunds' }), { ...kept, n: 0 });
  assert.deepEqual(await h.joiner.ok({ op: 'task', code: CODE, from: 'bob', act: 'claim', n: 1 }), { ...kept, n: 0 });
  const plan = await h.joiner.call({ op: 'plan', code: CODE, from: 'bob', act: 'edit', name: 'p', base: 0, text: '# P\n' });
  assert.ok(!plan.ok && /host is away/.test(plan.error), 'an edit is not kept: what comes next needs its version');
  // the first send of the post reached the host before the cut: the host has the line already
  await h.host.ok({ op: 'ping', session: 'sb-host', code: CODE, name: 'bob' });
  await h.host.ok({ op: 'append', code: CODE, draft: post('bob', 'while away', id, 'person') });
  clock.advance(4000);
  await linkIs(h, 'online');
  const host = await openFsStore({ home: h.host.home, code: CODE });
  assert.ok(host.ok);
  const said = async () => {
    const r = await host.value.read(0);
    assert.ok(r.ok);
    return r.value.flatMap(l => (l.entry.kind === 'post' || l.entry.kind === 'finding' ? [l.entry.text]
      : l.entry.kind === 'task' ? [`#${l.entry.task.n} ${l.entry.task.title} ${l.entry.task.status}`] : []));
  };
  await until('all kept writes landed', async () => ((await said()).length === 5 ? true : null));
  assert.deepEqual(await said(), ['#1 pdf open', 'while away', 'cents, not floats', '#2 refunds open', '#1 pdf claimed']);
  const outbox = `${roomDir(h.joiner.home, await fileKey(CODE))}/outbox`;
  await until('nothing left kept', async () => ((await fs.readdir(outbox)).length === 0 ? true : null));
  assert.deepEqual(await told(h), []);
});

test('a kept write the host refuses for good, or that waited a week, ends with one line for its author, once (R32)', async t => {
  const { h, clock, cut, block } = await setup(t);
  await h.host.ok({ op: 'task', code: CODE, from: 'alice', act: 'add', title: 'pdf' });
  block(true);
  cut();
  await linkIs(h, 'offline');
  await h.joiner.ok({ op: 'append', code: CODE, draft: { kind: 'finding', id: randomUUID(), from: 'bob', by: 'claude', text: 'old news' } });
  clock.advance(KEEP_MS);
  await h.joiner.ok({ op: 'task', code: CODE, from: 'bob', act: 'claim', n: 1 });
  await h.host.ok({ op: 'task', code: CODE, from: 'alice', act: 'claim', n: 1 }); // meanwhile, alice took it
  block(false);
  clock.advance(5000);
  await linkIs(h, 'online');
  const lines = await until('the line', async () => { const l = await told(h); return l.length ? l : null; });
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', new RegExp(`^2 things you did in ${CODE} while its host was away weren't kept; the first, your finding in ${CODE} wasn't kept: its host was away for 7 days$`));
  assert.deepEqual(await told(h), [], 'once');
  assert.deepEqual(await hostPosts(h), []);
});

for (const offline of [true, false]) {
  test(`a fork found ${offline ? 'on reconnect' : 'while online'}: a copy whose chain breaks is discarded for the host's snapshot and lines (R36)`, async t => {
    const { h, clock, cut } = await setup(t);
    const dir = roomDir(h.joiner.home, await fileKey(CODE));
    // the copy's last line rewritten: its cursor is no longer on the host's chain
    const text = await fs.readFile(logFile(dir), 'utf8');
    const forged = text.replace(/"by":"system"(?=[^\n]*\n$)/, '"by":"person"');
    assert.notEqual(forged, text);
    await fs.writeFile(logFile(dir), forged);
    if (offline) {
      cut();
      await linkIs(h, 'offline');
    }
    await h.host.ok({ op: 'append', code: CODE, draft: post('alice', 'after the fork') });
    if (offline) {
      clock.advance(4000);
      await linkIs(h, 'online');
    }
    const host = await openFsStore({ home: h.host.home, code: CODE });
    assert.ok(host.ok);
    const want = await host.value.read(0);
    assert.ok(want.ok);
    const copy = new MirrorStore(dir, { append: () => Promise.resolve({ ok: true, value: null }), putDoc: () => Promise.resolve(), putBlob: () => Promise.resolve() });
    const got = await until('the copy resynced', async () => {
      const r = await copy.catchup();
      return r.ok && r.value.lines.at(-1)?.hash === want.value.at(-1)?.hash ? r.value : null;
    });
    assert.deepEqual(got.lines.map(l => l.hash), want.value.map(l => l.hash));
    assert.ok(!(await fs.readFile(logFile(dir), 'utf8')).includes('"by":"person","machine":"mB"'), 'the forged line is gone');
  });
}

test('the host restarts: links are told the host is away, and come back to the same listener (R34)', async t => {
  const h = await twoHomes(t, { joinOpts: { timings: { ...timings, retryMs: 50, retryMaxMs: 100 } } });
  const { line } = await joinBob(h);
  await h.joiner.ok({ op: 'append', code: CODE, draft: joined('bob') });
  const port = /\?port=(\d+)#/.exec(line)?.[1];
  await h.restartHost();
  await linkIs(h, 'online');
  assert.ok((await h.joiner.ok({ op: 'append', code: CODE, draft: post('bob', 'back') })).seq > 0);
  const kept: unknown = JSON.parse(await fs.readFile(`${h.host.home}/host.json`, 'utf8'));
  assert.ok(typeof kept === 'object' && kept !== null && 'port' in kept && String(kept.port) === port, 'the listener kept its port');
});
