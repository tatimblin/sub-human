// Someone let in whose computer goes quiet (R15b, R34): asleep, or off the network, they show as away on the host and to
// everyone else, and here again once they're back, without a flicker while their link is well.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { REAL_CLOCK } from '../../core/clock.js';
import { isHere } from '../../core/entries.js';
import { fold } from '../../core/fold.js';
import { FsStore } from '../../store/fs-store.js';
import { fileKey, roomDir } from '../../home.js';
import type { Clock } from '../../net/link.js';
import type { Homes } from '../support/two-homes.js';
import { CODE, joinBob, linkIs, rawLink, twoHomes } from '../support/two-homes.js';
import { joined, until } from '../support/daemon.js';

const GONE = 400;
/** bob as the host's status line has him. */
async function bobOn(h: Homes): Promise<{ here: boolean; at: number | undefined }> {
  const store = new FsStore(roomDir(h.host.home, await fileKey(CODE)));
  const c = await store.catchup();
  assert.ok(c.ok);
  const bob = fold(c.value.snapshot, c.value.lines, await store.docs()).members.find(m => m.name === 'bob');
  return { here: bob !== undefined && isHere(bob), at: bob?.presence?.at };
}
const shows = (h: Homes, here: boolean) => until(`bob ${here ? 'here' : 'away'}`, async () => ((await bobOn(h)).here === here ? true : null));
/** bob let in and here, on a link that pings as `pingMs` says, and says it's here once awake for `awakeMs`. */
async function joinedBob(t: TestContext, pingMs: number, awakeMs = 200, clock?: Clock): Promise<Homes> {
  const h = await twoHomes(t, { hostOpts: { goneMs: GONE }, joinOpts: { timings: { retryMs: 20, retryMaxMs: 40, dialMs: 5000, pingMs, pongMs: 5000, tickMs: 50, awakeMs }, ...(clock && { clock }) } });
  await joinBob(h);
  await h.joiner.ok({ op: 'append', code: CODE, draft: joined('bob') });
  await h.joiner.ok({ op: 'put_doc', code: CODE, kind: 'presence', name: 'bob', doc: { name: 'bob', state: 'idle', at: Date.now() } });
  await shows(h, true);
  return h;
}

test('someone whose computer sleeps, its link gone, shows as away since they were last heard, though no session of theirs ended (R15b)', async t => {
  const h = await joinedBob(t, GONE / 4);
  const last = Date.now();
  await h.joinNet.stop(); // the daemon says nothing more, as when the lid closes: no `away` of bob's own
  await shows(h, false);
  const { at = 0 } = await bobOn(h);
  assert.ok(Math.abs(at - last) < GONE, `away since ${at - last} ms after the last word`);
});

test('a link that stays open and says nothing is closed, and its machine away; the next one that speaks is here (R15b)', async t => {
  const h = await joinedBob(t, GONE / 4);
  await h.joinNet.stop();
  await shows(h, false);
  const idle = { t: 'put_doc', id: 'p1', key: 'presence/bob', doc: { name: 'bob', state: 'idle', at: Date.now() } } as const;
  const asleep = await rawLink(h);
  asleep.send(idle);
  await shows(h, true);
  await asleep.closed;
  await shows(h, false);
  (await rawLink(h)).send(idle);
  await shows(h, true);
});

test('someone whose link is well never shows as away, however long they do nothing (R15b)', async t => {
  const h = await joinedBob(t, GONE / 8);
  for (const end = Date.now() + 3 * GONE; Date.now() < end; await sleep(20)) assert.ok((await bobOn(h)).here);
});

test('back from a sleep, someone is here again once their machine stays awake, or at once when they do something (R15b)', async t => {
  let slept = 0;
  const h = await joinedBob(t, GONE / 8, 2500, { now: () => Date.now() + slept, after: (ms, f) => REAL_CLOCK.after(ms, f) });
  /** The host has bob away, and bob's machine wakes and reaches the host again. */
  const wake = async (): Promise<void> => {
    (await rawLink(h)).send({ t: 'put_doc', id: 'p1', key: 'presence/bob', doc: { name: 'bob', state: 'away', at: Date.now() } });
    await shows(h, false);
    slept += 600_000;
    await h.restartHost();
    await linkIs(h, 'online');
  };
  await wake();
  await sleep(300);
  assert.ok(!(await bobOn(h)).here, 'awake a moment, as a Mac with its lid closed is now and then');
  await shows(h, true);
  await wake();
  await h.joiner.ok({ op: 'put_doc', code: CODE, kind: 'presence', name: 'bob', doc: { name: 'bob', state: 'working', at: Date.now() } });
  await until('bob here at once', async () => ((await bobOn(h)).here ? true : null), 1500);
});
