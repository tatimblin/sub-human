// The iroh pathway (R29d): its line, its binary's fetch and checks, the host publishing itself through an endpoint, and
// (with SUB_HUMAN_IROH_LIVE=1, which needs the network) a real join over iroh's relays that outlasts a host restart.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import type { Duplex } from 'node:stream';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { CODE, hostRoom, joinBob, linkIs, nextAsk, twoHomes } from '../support/two-homes.js';
import { home, until } from '../support/daemon.js';
import { call } from '../../net/daemon/client.js';
import { DOORS_MAX, INVITE_TTL_MS } from '../../core/host-rules.js';
import type { Result } from '../../core/result.js';
import { machineKey } from '../../keys.js';
import type { Channel } from '../../net/channel.js';
import { accept, connect, generateKeyPair } from '../../net/channel.js';
import type { NetOptions } from '../../net/daemon/net.js';
import { cardOf, format, mac, parse, parseShort } from '../../net/invite.js';
import { pipe } from '../../net/pathways/pipe.js';
import type { Endpoint } from '../../net/pathways/iroh.js';
import { VERSION, answer, ask, binaryFile, binding, open, platform, untar } from '../../net/pathways/iroh.js';

const ID = 'e855b2b090c65cab3415bc0150b5c85037c7f4a8b48c0b36c9d1ec04bd23e553';

test('iroh: a line names the host\'s endpoint id, and one with anything else is refused (R29d, R30)', () => {
  const line = format({ code: CODE, hostKey: generateKeyPair().pub, secret: Buffer.alloc(16, 7), via: { kind: 'iroh', id: ID } });
  assert.match(line, new RegExp(`^iroh://${ID}/${CODE}#[0-9a-z]{77}$`));
  const p = parse(line);
  assert.ok(p.ok);
  assert.deepEqual(p.value.via, { kind: 'iroh', id: ID });
  for (const bad of [line.replace(ID, ID.slice(1)), line.replace(ID, `u@${ID}`), line.replace(`/${CODE}`, `/${CODE}?x=1`), line.replace(ID, ID.toUpperCase().replace(/[0-9]/g, 'Z'))]) {
    assert.ok(!parse(bad).ok, bad);
  }
});

test('iroh: each platform with a build is named as its package is, glibc and musl apart', () => {
  assert.equal(platform('darwin', 'arm64', false), 'darwin-arm64');
  assert.equal(platform('linux', 'x64', true), 'linux-x64-gnu');
  assert.equal(platform('linux', 'arm64', false), 'linux-arm64-musl');
  assert.equal(platform('win32', 'x64', false), null);
  assert.equal(platform('linux', 'ia32', true), null);
});

/** A tar holding `files`, as npm packs one. */
function tar(files: Record<string, Buffer>): Buffer {
  const out: Buffer[] = [];
  for (const [name, body] of Object.entries(files)) {
    const h = Buffer.alloc(512);
    h.write(name, 0, 'latin1');
    h.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
    out.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return Buffer.concat([...out, Buffer.alloc(1024)]);
}

test('iroh: one file comes out of a package\'s tar, and none from a tar without it', () => {
  const t = tar({ 'package/package.json': Buffer.from('{}'), 'package/iroh.x.node': Buffer.alloc(1300, 9) });
  assert.deepEqual(untar(t, 'package/iroh.x.node'), Buffer.alloc(1300, 9));
  assert.equal(untar(t, 'package/other'), null);
});

test('iroh: a package that is not the pinned one is never written or loaded, and a later use fetches again', async () => {
  const h = await home();
  const p = platform();
  assert.ok(p !== null, 'the tests run where iroh has a build');
  const fetched: string[] = [];
  const fake = (body: Buffer) => (url: string): Promise<Response> => { fetched.push(url); return Promise.resolve(new Response(new Uint8Array(body))); };
  const r = await binding(h, fake(gzipSync(tar({ [`package/iroh.${p}.node`]: Buffer.from('not iroh') }))));
  assert.ok(!r.ok && /not the one sub-human pins/.test(r.error), r.ok ? '' : r.error);
  assert.equal(fetched[0], `https://registry.npmjs.org/@number0/iroh-${p}/-/iroh-${p}-${VERSION}.tgz`);
  await assert.rejects(fs.access(binaryFile(h, p)));
  const down = await binding(h, () => Promise.resolve(new Response('', { status: 503 })));
  assert.ok(!down.ok && /npm answered 503/.test(down.error), down.ok ? '' : down.error);
});

test('iroh: a binary in the home that is not the pinned one is refused, not loaded', async () => {
  const h = await home();
  const p = platform() ?? assert.fail('no build');
  await fs.mkdir(path.dirname(binaryFile(h, p)), { recursive: true });
  await fs.writeFile(binaryFile(h, p), 'tampered');
  const r = await open(h, generateKeyPair(), () => undefined, () => Promise.reject(new Error('no fetch')));
  assert.ok(!r.ok && /delete it and try again/.test(r.error), r.ok ? '' : r.error);
});

type Accept = Parameters<typeof pipe>[0];
/** Endpoint stand-ins for both sides: the host's serve() turns its on, a dial reaches the host's accept, and a knock whoever answers at that door. */
function fakeIroh(served: boolean[], doors = new Map<string, Accept>()): (key: unknown, accept: Accept) => Promise<{ ok: true; value: Endpoint }> {
  let host: Accept | null = null;
  const lost = (): Promise<never> => Promise.reject(new Error('iroh found no way there'));
  const to = (accept: Accept): Promise<Duplex> => pipe(accept, `iroh:${'b'.repeat(64)}`)({ kind: 'iroh', id: ID }, CODE);
  return (_key, accept) => Promise.resolve({
    ok: true,
    value: {
      id: ID,
      dial: id => (id === ID && host && served.at(-1) ? to(host) : lost()),
      serve: on => { served.push(on); if (on) host = accept; },
      door(key, card) {
        const at = key.toString('hex');
        doors.set(at, (stream, source) => { void answer(stream, card).then(() => { accept(stream, source); }, () => undefined); });
        return Promise.resolve({ ok: true, value: { close: () => { doors.delete(at); return Promise.resolve(); } } });
      },
      async knock(key) {
        const there = doors.get(key.toString('hex'));
        const stream = await (there && served.at(-1) ? to(there) : lost());
        return { stream, card: await ask(stream) };
      },
      close: () => { doors.clear(); return Promise.resolve(); },
    },
  });
}
/** Both homes on the one fake iroh, alice in the room, and a line for bob. */
async function invited(t: TestContext, hostOpts: Partial<NetOptions> = {}) {
  const doors = new Map<string, Accept>(), iroh = fakeIroh([], doors);
  const h = await twoHomes(t, { hostOpts: { iroh, ...hostOpts }, dial: null, joinOpts: { iroh } });
  await hostRoom(h);
  const { line } = await h.host.ok({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'iroh' });
  return { h, doors, line };
}
const errorOf = (r: Result<unknown>): string => (r.ok ? '' : r.error);

test('short line: 37 characters, no address or key in it, and the host keeps no copy of it (R30a)', async t => {
  const { h, line } = await invited(t);
  assert.match(line, new RegExp(`^${CODE}-[0-9a-hjkmnp-tv-z]{26}$`));
  const kept = await fs.readFile(path.join(h.host.home, 'host.json'), 'utf8');
  assert.ok(!kept.includes(line.slice(CODE.length + 1, -13)), 'the secret half is not on disk');
  assert.ok((await h.joiner.call({ op: 'dial', line: ` ${CODE.toUpperCase()}-${line.slice(-26).toUpperCase().replace(/1/g, 'L').replace(/0/g, 'O')}\n`, name: 'bob' })).ok, 'upper case and look-alikes read the same');
  const ask = await nextAsk(h);
  assert.deepEqual([ask.kind, ask.name], ['admit', 'bob']);
});

test('short line: whoever has the line and answers at its door in the host\'s place is refused, and is sent nothing but a knock (R30a)', async t => {
  const { h, doors, line } = await invited(t);
  const [at] = doors.keys();
  assert.ok(at !== undefined);
  const mine = generateKeyPair(), got: Buffer[] = [];
  doors.set(at, stream => { stream.on('data', (b: Buffer) => { got.push(b); }); stream.write(cardOf(mine.pub, ID)); });
  assert.equal(errorOf(await h.joiner.call({ op: 'dial', line, name: 'bob' })), 'whoever answered is not the host the line names; nothing was sent. Ask the host for a new invite');
  assert.deepEqual(Buffer.concat(got), Buffer.of(1));
  assert.equal(await h.joiner.ok({ op: 'link', code: CODE }), null, 'no link is left waiting');
});

test('short line: showing the host\'s own card gets an impostor no further, since the channel needs the host\'s key (R29c, R30a)', async t => {
  const { h, doors, line } = await invited(t);
  const [at] = doors.keys();
  assert.ok(at !== undefined);
  const key = await machineKey(h.host.home);
  assert.ok(key.ok);
  const mine = generateKeyPair(), seen: Promise<unknown>[] = [];
  doors.set(at, stream => { seen.push(answer(stream, cardOf(key.value.pub, ID)).then(() => accept(stream, { s: mine, admit: () => true }).then(() => 'in', () => 'out'))); });
  assert.match(errorOf(await h.joiner.call({ op: 'dial', line, name: 'bob' })), /^(whoever answered is not the host|the room's host could not be reached)/);
  assert.deepEqual(await Promise.all(seen), ['out'], 'the name, machine and proof never reached it');
});

test('short line: a mistyped one says to check it, and one cut short says so before anything is dialled (R30a)', async t => {
  const { h, line } = await invited(t);
  const wrong = line.replace(/.{26}$/, w => (w.startsWith('a') ? 'b' : 'a') + w.slice(1));
  assert.equal(errorOf(await h.joiner.call({ op: 'dial', line: wrong, name: 'bob' })), 'the room\'s host could not be reached (iroh found no way there); nothing was sent. Check that the line was copied whole and that the host\'s computer is on. Ask the host for an invite made with --public, --tailnet or --ssh');
  assert.equal(errorOf(await h.joiner.call({ op: 'dial', line: line.slice(0, -1), name: 'bob' })), `the invite is cut short: ${CODE}- is followed by 26 letters and digits; nothing was sent`);
});

/** A use of `line` by hand, from another machine, as net/link.ts makes one. */
async function useLine(doors: Map<string, Accept>, line: string, name: string): Promise<Channel> {
  const p = parseShort(line);
  assert.ok(p?.ok);
  const there = doors.get((await p.value.door()).toString('hex')) ?? assert.fail('no door for that line');
  const stream = await pipe(there, 'iroh:another')({ kind: 'iroh', id: ID }, CODE);
  const inv = await p.value.open(await ask(stream)), me = generateKeyPair();
  return connect(stream, { s: me, rs: inv.hostKey, payload: Buffer.from(JSON.stringify({ code: CODE, name, machine: 'mC', mac: mac(inv, me.pub).toString('base64url') })) });
}

test('short line: a restarted host still answers it, and a second use refuses both and tells the host (R30, R30a)', async t => {
  const { h, doors, line } = await invited(t);
  await h.restartHost();
  assert.equal(doors.size, 1, 'the door is open again');
  assert.ok((await h.joiner.call({ op: 'dial', line, name: 'bob' })).ok);
  assert.equal((await nextAsk(h)).kind, 'admit');
  await useLine(doors, line, 'mallory');
  assert.equal((await nextAsk(h)).kind, 'again');
  await linkIs(h, 'stopped');
});

test('short line: an expired one says so, though its door is only answered to say it (R30, R30a)', async t => {
  let late = 0;
  const { h, line } = await invited(t, { now: () => Date.now() + late });
  late = INVITE_TTL_MS;
  assert.ok((await h.joiner.call({ op: 'dial', line, name: 'bob' })).ok);
  const s = await linkIs(h, 'stopped');
  assert.equal(s?.why, 'this invite has expired. Ask for a new one');
  assert.deepEqual((await h.host.ok({ op: 'asks', session: 'sa' })).asks, []);
});

test('short line: only the newest doors stay open, and a taken back line\'s closes with the next invite (R30a)', async t => {
  const { h, doors } = await invited(t);
  const made: string[] = [];
  for (let i = 0; i < DOORS_MAX; i++) made.push((await h.host.ok({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'iroh' })).id);
  assert.equal(doors.size, DOORS_MAX);
  await h.host.ok({ op: 'uninvite', code: CODE, from: 'alice', id: made.at(-1) ?? '' });
  await h.host.ok({ op: 'uninvite', code: CODE, from: 'alice', id: made.at(-2) ?? '' });
  await h.host.ok({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'iroh' });
  assert.equal(doors.size, DOORS_MAX);
});

test('iroh: a long line from an older host still joins (R29d, R30a)', async t => {
  const { h } = await invited(t);
  const key = await machineKey(h.host.home);
  assert.ok(key.ok);
  // reaches the host, which knows no such invite: the line itself was read and dialled
  const line = format({ code: CODE, hostKey: key.value.pub, secret: Buffer.alloc(16, 7), via: { kind: 'iroh', id: ID } });
  assert.doesNotMatch(errorOf(await h.joiner.call({ op: 'dial', line, name: 'bob' })), /not an invite line|is not the host/);
});

test('iroh: an invite publishes the host through its endpoint and a join comes in by its id; a restart serves it again (R29, R29d)', async t => {
  const served: boolean[] = [];
  const iroh = fakeIroh(served);
  const h = await twoHomes(t, { hostOpts: { iroh }, dial: null, joinOpts: { iroh } });
  const { line } = await joinBob(h, 'iroh');
  assert.match(line, new RegExp(`^${CODE}-[0-9a-z]{26}$`));
  assert.deepEqual(served, [true]);
  const kept: unknown = JSON.parse(await fs.readFile(path.join(h.host.home, 'host.json'), 'utf8'));
  assert.deepEqual(Reflect.get(kept ?? {}, 'forwards'), ['iroh']);
  await h.restartHost();
  assert.deepEqual(served, [true, true], 'the restarted host serves its endpoint again');
  await linkIs(h, 'online');
});

test('iroh: with no build here or no npm, the invite says why in one line, names the other ways, and no line is made (R29d)', async t => {
  const h = await twoHomes(t, { hostOpts: { iroh: () => Promise.resolve({ ok: false, error: 'iroh has no build for plan9 mips' }) } });
  await hostRoom(h);
  const r = await h.host.call({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'iroh' });
  assert.equal(r.ok ? '' : r.error, 'iroh has no build for plan9 mips. Type /room invite --public, --tailnet or --ssh to invite another way');
});

test('iroh: a join that finds no way to the host says so and asks for another way, in one line (R29d)', async t => {
  const served: boolean[] = [];
  const iroh = fakeIroh(served);
  const h = await twoHomes(t, { hostOpts: { iroh }, dial: null, joinOpts: { iroh } });
  await hostRoom(h);
  const { line } = await h.host.ok({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'iroh' });
  served.push(false); // the host's endpoint unreachable
  const r = await h.joiner.call({ op: 'dial', line, name: 'bob' });
  assert.equal(r.ok ? '' : r.error, 'the room\'s host could not be reached (iroh found no way there); nothing was sent. Check that the line was copied whole and that the host\'s computer is on. Ask the host for an invite made with --public, --tailnet or --ssh');
});

test('iroh: a join while iroh is still being fetched says to try the line again, inside its call, and knocks on nobody (R29d)', { timeout: 20_000 }, async t => {
  const served: boolean[] = [];
  const iroh = fakeIroh(served);
  const slow: typeof iroh = async (k, a) => { await sleep(5_000); return iroh(k, a); };
  const h = await twoHomes(t, { hostOpts: { iroh }, dial: null, joinOpts: { iroh: slow } });
  await hostRoom(h);
  const { line } = await h.host.ok({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'iroh' });
  const r = await call(h.joiner.home, { op: 'dial', line, name: 'bob' }, 10_000);
  assert.equal(r.ok ? '' : r.error, 'sub-human is fetching iroh (about 6 MB, once); try again in a minute');
  await sleep(1_500);
  assert.deepEqual((await h.host.ok({ op: 'asks', session: 'sa' })).asks, []);
  assert.ok((await call(h.joiner.home, { op: 'dial', line, name: 'bob' }, 10_000)).ok, 'the same line works once iroh is here');
});

test('iroh: a home it can\'t be written to is a refusal, tried afresh next time, and never keeps the daemon from stopping (R29d)', async t => {
  let tries = 0;
  const h = await twoHomes(t, { hostOpts: { iroh: () => { tries++; return Promise.reject(new Error('ENOSPC: no space left')); } } });
  await hostRoom(h);
  for (const n of [1, 2]) {
    const r = await h.host.call({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'iroh' });
    assert.match(r.ok ? '' : r.error, /^iroh did not start \(ENOSPC: no space left\)\. Type \/room invite --public/);
    assert.equal(tries, n);
  }
  await h.restartHost();
});

test('iroh: a host whose endpoint doesn\'t come up at a restart is reachable once it does (R29d)', async t => {
  const served: boolean[] = [];
  const iroh = fakeIroh(served);
  let down = false;
  const flaky: typeof iroh = (k, a) => (down ? Promise.reject(new Error('no network')) : iroh(k, a));
  const h = await twoHomes(t, { hostOpts: { iroh: flaky, republishMs: 50 }, dial: null, joinOpts: { iroh } });
  await joinBob(h, 'iroh');
  down = true;
  await h.restartHost();
  assert.deepEqual(served, [true]);
  down = false;
  await until('the endpoint served again', () => Promise.resolve(served.length === 2 ? true : null));
  await linkIs(h, 'online');
});

test('iroh, live: two homes join over real iroh by the host\'s id, and the room comes back after the host restarts (R29d)', {
  skip: process.env.SUB_HUMAN_IROH_LIVE === '1' ? false : 'set SUB_HUMAN_IROH_LIVE=1 (needs the network)',
  timeout: 120_000,
}, async t => {
  const h = await twoHomes(t, { dial: null });
  // the repo's own copy of the pinned binary, so the test fetches nothing from npm
  const p = platform() ?? assert.fail('no build');
  for (const side of [h.host, h.joiner]) {
    await fs.mkdir(path.dirname(binaryFile(side.home, p)), { recursive: true });
    await fs.copyFile(path.join(import.meta.dirname, '../../../../node_modules/@number0', `iroh-${p}`, `iroh.${p}.node`), binaryFile(side.home, p));
  }
  const { line } = await joinBob(h, 'iroh');
  assert.equal(line.length, CODE.length + 27);
  await h.restartHost();
  await linkIs(h, 'online');
  const placed = await h.joiner.ok({ op: 'append', code: CODE, draft: { kind: 'joined', id: crypto.randomUUID(), from: 'bob', by: 'system' } });
  assert.ok(placed.seq > 0);
});
