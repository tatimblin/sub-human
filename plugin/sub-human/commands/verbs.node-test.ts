import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { NOT_RUNNING, sessionFile } from '../core/api.js';
import { openedCode } from '../core/join.js';
import { runCommand } from './index.js';
import { CC_NEEDED, MODULES_OFF } from './bare.js';
import { nodeRuns } from './doctor.js';
import type { Ctx } from './types.js';
import { PROBED, fakeHome } from '../test/support/fake-daemon.js';
import type { FakeHome } from '../test/support/fake-daemon.js';
import { GIT_ALICE, testCtx } from '../test/support/command-ctx.js';
import { must } from '../test/support/must.js';

/** alice in a new room, and bob beside her in a second session; the room's code. */
async function room(): Promise<{ fake: FakeHome; alice: Ctx; bob: Ctx; code: string }> {
  const fake = fakeHome();
  const alice = testCtx(fake);
  const bob = testCtx(fake, { session: 'session-2', run: { ...GIT_ALICE, 'git config --get user.name': 'bob' } });
  await runCommand('', alice);
  await runCommand('', bob);
  return { fake, alice, bob, code: await fake.code() };
}

test('who lists the members here, their machines, state, focus and where they work, each one line with no escapes (R4, R14); and when the host is away (R34)', async () => {
  const { fake, alice, code } = await room();
  await fake.daemon.putDoc(code, { kind: 'focus', doc: { name: 'bob', text: 'paging\u001b[2J\nhandler', repo: 'web', branch: 'pag\u001b[0ming', at: 1 } });
  await fake.daemon.putDoc(code, { kind: 'presence', doc: { name: 'alice', state: 'working', at: 1 } });
  await fake.daemon.putDoc(code, { kind: 'presence', doc: { name: 'bob', state: 'working', waiting: true, at: 1 } });
  assert.deepEqual(await runCommand('who', alice), { kind: 'say', text: [
    `${code} · 2 here`,
    'alice (you) · laptop · working · api on main',
    'bob · laptop · waiting on a permission prompt · paging handler · web on paging',
  ].join('\n') });
  for (const phase of ['host_away', 'offline'] as const) {
    fake.linked.set(code, { phase, why: null });
    assert.equal((await runCommand('who', alice)).text.split('\n')[0], `${code} · 2 here · host away`, phase);
  }
});

test('a member is here on each machine whose presence isn\'t away, and nowhere once all are: still a member', async () => {
  const { fake, alice, bob, code } = await room();
  const store = await fake.store(code);
  await store.putDoc('presence', 'alice@desk', { name: 'alice', state: 'working', machine: 'desk', at: 2 });
  const line = async () => (await runCommand('who', bob)).text.split('\n').find(l => l.startsWith('alice'));
  assert.match(must(await line(), 'alice'), /^alice · desk, laptop · /);
  await fake.daemon.retire(alice.session);
  assert.match(must(await line(), 'alice'), /^alice · desk · /);
  await store.putDoc('presence', 'alice@desk', { name: 'alice', state: 'away', machine: 'desk', at: 3 });
  assert.equal(await line(), undefined, 'away everywhere: not here');
  assert.deepEqual(await fake.kinds(code), ['joined', 'joined'], 'and still a member: no left');
});

test('who, tasks, leave and kick in a session in no room say so', async () => {
  const ctx = testCtx(fakeHome());
  assert.equal((await runCommand('who', ctx)).text, 'This session is in no room. Type /room to join one.');
  assert.equal((await runCommand('tasks', ctx)).text, 'This session is in no room. Type /room to join one.');
  assert.equal((await runCommand('leave', ctx)).text, 'This session is in no room.');
  assert.equal((await runCommand('kick bob', ctx)).kind, 'refused');
});

test('tasks lists the open tasks with owners and blockers, one line each, and counts the done ones (R24)', async () => {
  const { fake, alice, code } = await room();
  assert.equal((await runCommand('tasks', alice)).text, `${code} has no tasks yet.`);
  const task = (n: number, title: string, rest: object) => fake.host(code, [{
    kind: 'task', from: 'alice', by: 'system', task: { n, title, status: 'open', addedBy: 'alice', blockedBy: [], ...rest },
  }]);
  await task(1, 'store paging', { status: 'claimed', owner: 'alice' });
  await task(2, 'handler\u001b[2J\npaging', { blockedBy: [1] });
  await task(3, 'schema', { status: 'done', owner: 'bob' });
  assert.equal((await runCommand('tasks', alice)).text, [
    `${code} · 2 open`, '#1 alice\'s · store paging', '#2 open · handler paging · after #1', '1 done',
  ].join('\n'));
});

test('leave writes left and an away presence, and forgets the session; another session as the name keeps it (R3)', async () => {
  const { fake, alice, bob, code } = await room();
  const alice2 = testCtx(fake, { session: 'session-3' });
  await runCommand('', alice2);
  assert.equal((await runCommand('leave', alice2)).text, `You left ${code}.`);
  const lefts = async () => (await fake.lines(code)).filter(l => l.includes('"kind":"left"')).length;
  assert.equal(await lefts(), 0, 'no left while another session holds the name');
  assert.equal((await fake.presence(code, 'alice'))?.state, 'idle', 'alice is still here in session-1');
  assert.equal((await runCommand('leave', alice)).text, `You left ${code}.`);
  assert.equal(await lefts(), 1);
  assert.equal(await alice.sessions.get('session-1'), null);
  const s = await fake.rooms.state(code);
  assert.ok(s.ok);
  assert.deepEqual(s.value.members.map(m => [m.name, m.machines.length, m.presence?.state]), [['alice', 0, 'away'], ['bob', 1, 'idle']]);
  assert.equal((await runCommand('who', bob)).text, `${code} · 1 here\nbob (you) · laptop · idle · api on main`);
});

test('leave names the tasks I still hold, once I have really left; anyone may release them (R3, #39)', async () => {
  const { fake, alice, code } = await room();
  const task = (n: number, title: string, rest: object) => fake.host(code, [{
    kind: 'task', from: 'alice', by: 'system', task: { n, title, status: 'open', addedBy: 'alice', blockedBy: [], ...rest },
  }]);
  await task(1, 'store paging', { status: 'claimed', owner: 'alice' });
  await task(2, 'schema\nv2', { status: 'claimed', owner: 'alice' });
  await task(3, 'docs', { status: 'done', owner: 'alice' });
  await task(4, 'handler', { status: 'claimed', owner: 'bob' });
  const alice2 = testCtx(fake, { session: 'session-3' });
  await runCommand('', alice2);
  assert.equal((await runCommand('leave', alice2)).text, `You left ${code}.`, 'still in as alice in session-1');
  assert.equal((await runCommand('leave', alice)).text, `You left ${code}. You still hold #1 (store paging), #2 (schema v2); anyone in ${code} can release them.`);
});

test('a leave the daemon refuses keeps the session in the room, to try again', async () => {
  const { fake, alice, code } = await room();
  fake.down = 'sub-human did not answer; nothing was done';
  assert.deepEqual(await runCommand('leave', alice), { kind: 'refused', text: `You're still in ${code}: sub-human did not answer; nothing was done` });
  assert.equal((await alice.sessions.get('session-1'))?.code, code);
});

test('a leave retried after its left was stored writes it once: the pointer keeps the left\'s id', async () => {
  const { fake, alice, code } = await room();
  const p = must(await alice.sessions.get('session-1'), 'the pointer');
  assert.equal((await runCommand('leave', alice)).text, `You left ${code}.`);
  // the pointer outlived its left (a crash before it was removed): the retry carries the same leave id
  await fs.writeFile(sessionFile(fake.dir, p.id), JSON.stringify({ code: p.code, name: p.name, title: p.title, leave: p.leave }));
  assert.equal((await runCommand('leave', alice)).text, `You left ${code}.`);
  assert.equal((await runCommand('leave', alice)).text, 'This session is in no room.');
  const lines = (await fake.lines(code)).filter(l => l.includes('"kind":"left"'));
  assert.equal(lines.length, 1);
});

test('kick removes a member for good; never yourself, nobody unknown, nobody twice (R31)', async () => {
  const { fake, alice, bob, code } = await room();
  assert.equal((await runCommand('kick', alice)).text, 'Nobody was removed. Type /room kick NAME.');
  assert.equal((await runCommand('kick alice', alice)).text, 'You were not removed: to go, type /room leave.');
  assert.equal((await runCommand('kick zed', alice)).text, `zed was not removed: there is no zed in ${code}.`);
  assert.deepEqual(await runCommand('kick bob', alice), { kind: 'say', text: `bob is removed from ${code} for good.` });
  assert.equal((await runCommand('kick bob', alice)).text, `bob is already removed from ${code}.`);
  assert.deepEqual(fake.calls.filter(c => c.startsWith('kick')), [`kick ${code} bob alice`]);
  assert.match((await runCommand('leave', bob)).text, /^You're still in .*: bob was removed/);
});

test('help is at most six lines (R4)', async () => {
  const ctx = testCtx(fakeHome());
  const help = await runCommand('help', ctx);
  assert.ok(help.text.split('\n').length <= 6);
  assert.match(help.text, /^\/room \[NAME\]/);
  assert.deepEqual(fakeHome().calls, []);
});

test('news reaches the command only where hooks modules are off: one line saying so (the module draws it)', async () => {
  assert.equal((await runCommand('news', testCtx(fakeHome()))).text, 'This session is in no room. Type /room to join one.');
  const { alice } = await room();
  assert.deepEqual(await runCommand('news', alice), {
    kind: 'refused', text: "News wasn't shown: Claude Code's hooks modules are off in this session, and they draw it. /room who shows what each member is doing.",
  });
});

test('invite: how to install, then one line for NAME, or for anyone, by the pathway asked, else the default (R30)', async () => {
  const { fake, alice, code } = await room();
  const r = await runCommand('invite carol', alice);
  assert.equal(r.kind, 'say');
  assert.match(r.text, new RegExp(`^Send carol this\\. .*\n.*type these one at a time.*\n/plugin marketplace add tatimblin/sub-human\n/plugin install sub-human@sub-human\n/room join ssh://devbox/${code}\\?port=7420#0+$`));
  assert.doesNotMatch(r.text, /minute|hour|day|expire/, 'how long it lasts is said only once it has expired');
  await runCommand('invite carol --ssh', alice);
  assert.deepEqual(fake.calls.filter(c => c.startsWith('invite')), [`invite ${code} carol iroh alice`, `invite ${code} carol ssh alice`]);
  // with no name it is for anyone, and a NAME that can't be one, two of them or an unknown flag makes none
  assert.match((await runCommand('invite', alice)).text, /^Send them this\. It works once, /);
  assert.equal((await runCommand('invite --tailnet', alice)).kind, 'say');
  assert.deepEqual(fake.calls.filter(c => c.startsWith('invite')).slice(2), [`invite ${code} * iroh alice`, `invite ${code} * tailnet alice`]);
  for (const bad of ['invite carol --forward', 'invite carol dan', 'invite room', 'invite *']) assert.equal((await runCommand(bad, alice)).kind, 'refused', bad);
});

test('invite from a session in no room joins one first, as a bare /room does, and says so (R1, R30)', async () => {
  const fake = fakeHome();
  const alice = testCtx(fake);
  assert.equal((await runCommand('invite carol --forward', alice)).kind, 'refused');
  assert.deepEqual(fake.calls, [], 'a mistyped invite opens nothing');
  const first = await runCommand('invite carol', alice);
  const code = await fake.code();
  assert.ok(first.kind === 'say' && first.text.startsWith(`You opened room ${code} as alice.\nSend carol this. `), first.text);
  assert.equal(openedCode(first.text), code, 'the row above the prompt learns the room is new');
  assert.deepEqual(fake.calls, ['join session-1 alice', `invite ${code} carol iroh alice`]);
  // the open room, not another; and a refused invite still says this session is in it
  fake.failing.set('invite', 'Tailscale isn\'t installed here');
  assert.deepEqual(await runCommand('invite carol', testCtx(fake, { session: 'session-2', cwd: '/work/web', run: { ...GIT_ALICE, 'git config --get user.name': 'bob' } })), {
    kind: 'refused', text: `You're in ${code} as bob, with alice.\nNo invite was made: Tailscale isn't installed here`,
  });
});

test('invite from a session in no room makes none where it can join none: several rooms open, or modules off (C1)', async () => {
  const fake = fakeHome();
  fake.modules = false;
  assert.deepEqual(await runCommand('invite carol', testCtx(fake)), { kind: 'refused', text: `No invite was made. ${MODULES_OFF}` });
  fake.modules = true;
  for (const code of ['vole-0001', 'wren-0002']) {
    await fake.host(code, [{ kind: 'joined', from: 'x', by: 'system' }]);
    assert.ok((await fake.daemon.putDoc(code, { kind: 'presence', doc: { name: 'x', state: 'idle', at: 1 } })).ok);
  }
  assert.deepEqual(await runCommand('invite carol', testCtx(fake)), {
    kind: 'refused', text: 'No invite was made. Rooms open here: vole-0001, wren-0002. Type /room ROOM to join one.',
  });
  assert.deepEqual(fake.calls.filter(c => c.startsWith('invite')), []);
});

test('join: the line is dialled for this session as the git name, answered at once with the check (R30); none where modules are off (C1)', async () => {
  const fake = fakeHome();
  const line = `ssh://devbox/otter-4821?port=7420#${'0'.repeat(77)}`;
  fake.modules = false;
  assert.deepEqual(await runCommand(`join ${line}`, testCtx(fake)), { kind: 'refused', text: MODULES_OFF });
  fake.modules = true;
  assert.deepEqual(await runCommand(`join ${line}`, testCtx(fake)), { kind: 'say', text: 'Tell the host: 1f2e-3d4c. Waiting to be let into otter-4821…' });
  assert.deepEqual(fake.calls.filter(c => c.startsWith('dial')), ['dial alice session-1'], 'one dial, and nothing before modules were on');
  const host = testCtx(fake, { session: 'session-h' });
  await runCommand('', host);
  assert.match((await runCommand(`join ${line}`, host)).text, /so it joined no other/);
});

test('doctor: node, the socket path, the module, the version checked on, every room log, sshd, Tailscale and iroh (R29b, R29d)', async () => {
  const { fake, code } = await room();
  const ran: string[] = [];
  const answers: Record<string, string> = { 'sshd -G': 'port 22\nallowtcpforwarding yes', 'tailscale status --json': '{"Version":"1.80","BackendState":"Running"}' };
  const well = { ...testCtx(fake, { env: { SUB_HUMAN_HOME: '/h' } }), run: (p: string, args: readonly string[]) => { ran.push(p); return Promise.resolve(answers[[p, ...args].join(' ')] ?? null); } };
  assert.equal((await runCommand('doctor', well)).text, [
    'ok    node 24.11.1',
    'ok    home /h',
    'ok    hooks module on in 1 session here',
    `ok    sub-human is checked on Claude Code ${PROBED}`,
    'ok    1 room here, every log intact',
    'ok    sshd allows TCP forwarding, so an ssh invite works',
    'ok    Tailscale is running, so a --public or --tailnet invite works',
    'ok    iroh isn\'t here yet; the first invite or join fetches it (about 6 MB) from npm',
  ].join('\n'));
  assert.deepEqual(ran, ['sshd', 'tailscale'], 'never the claude on PATH');
  await fake.forge(code, ls => ls.map((l, i) => (i === 0 ? l.replace('"alice"', '"mallory"') : l)));
  fake.down = 'sub-human did not answer; nothing was done';
  const long = `/${'d'.repeat(100)}`;
  const sick = testCtx(fake, { nodeVersion: '23.4.0', env: { SUB_HUMAN_INVITE: 'carrier-pigeon', SUB_HUMAN_HOME: long }, run: { 'sshd -G': 'AllowTcpForwarding no', 'tailscale status --json': '{"BackendState":"NeedsLogin"}' } });
  const lines = (await runCommand('doctor', sick)).text.split('\n');
  assert.match(must(lines[0], 'node'), /^fix   node 23\.4\.0 can't run sub-human/);
  assert.equal(lines[1], 'fix   the home\'s path is too long for sub-human (113 bytes, at most 103); set SUB_HUMAN_HOME to a shorter path');
  assert.match(must(lines[2], 'module'), /^fix   sub-human did not answer/);
  assert.match(must(lines[4], 'rooms'), new RegExp(`^fix   room logs that don't read: ${code} \\(the log of ${code} does not read \\(fork`));
  assert.equal(lines[5], 'ok    sshd has AllowTcpForwarding no; only an ssh invite needs it, set to yes in sshd_config');
  assert.equal(lines[6], 'ok    Tailscale is NeedsLogin, not running; only a --public or --tailnet invite needs it');
  assert.equal(lines[8], 'fix   SUB_HUMAN_INVITE=carrier-pigeon is not iroh, public, tailnet or ssh; iroh is used');
  fake.down = null;
  fake.cc = [PROBED, '0.0.1'];
  const none = testCtx(fake, { run: {} });
  const text = (await runCommand('doctor', none)).text.split('\n');
  assert.equal(text[3], `ok    sub-human is checked on Claude Code ${PROBED}; sessions here run 0.0.1, which it was not checked on`);
  assert.equal(text[5], 'ok    no sshd here to read; only an ssh invite needs one, on the machine that invites');
  assert.equal(text[6], 'ok    Tailscale isn\'t installed or doesn\'t answer; only a --public or --tailnet invite needs it');
  // the same is a fix where this machine's own invites go that way
  for (const [via, n] of [['ssh', 5], ['public', 6], ['tailnet', 6]] as const) {
    const picked = testCtx(fake, { env: { SUB_HUMAN_HOME: '/h', SUB_HUMAN_INVITE: via }, run: { 'sshd -G': 'AllowTcpForwarding no' } });
    assert.match((await runCommand('doctor', picked)).text.split('\n')[n] ?? '', /^fix   (sshd|Tailscale)/, via);
  }
  fake.unwritable = 'ENOSYS';
  const stuck = (await runCommand('doctor', testCtx(fake, { env: { SUB_HUMAN_HOME: '/h' }, run: {} }))).text.split('\n');
  assert.deepEqual(stuck.slice(1, 4), ['ok    home /h', 'fix   sub-human can\'t write to /h (ENOSYS); the next /room command starts it again', 'ok    hooks module on in 1 session here']);
});

test('doctor where sub-human isn\'t running: /room starts it, or /room who for a session in a room; neither says to restart claude', async () => {
  const fake = fakeHome();
  fake.down = NOT_RUNNING;
  const module = async () => (await runCommand('doctor', testCtx(fake, { run: {} }))).text.split('\n')[2];
  assert.equal(await module(), 'ok    sub-human isn\'t running yet; /room starts it');
  fake.down = null;
  await runCommand('', testCtx(fake));
  fake.down = NOT_RUNNING;
  assert.equal(await module(), 'fix   sub-human isn\'t running, and this session is in a room; /room who starts it again');
});

test('nodeRuns: 22.18+, 24.3+, 25 on; never 23', () => {
  for (const [v, want] of [['22.18.0', true], ['22.17.9', false], ['23.11.0', false], ['24.2.0', false], ['v24.3.0', true], ['25.0.0', true], ['20.1.0', false]] as const) {
    assert.equal(nodeRuns(v), want, v);
  }
});

test('where the module can\'t load, /room, /room join and doctor say which Claude Code is needed and how to update; the READMEs name the same one (C1)', async () => {
  const fake = fakeHome();
  fake.modules = false;
  fake.sessions = 0;
  const ctx = testCtx(fake, { run: {} });
  const said = [(await runCommand('alice', ctx)).text, (await runCommand('join ssh://devbox/otter-4821?port=7420#0 alice', ctx)).text, (await runCommand('doctor', ctx)).text.split('\n')[2]];
  for (const text of said) assert.match(must(text, 'the line'), new RegExp(`Claude Code ${CC_NEEDED.replaceAll('.', '\\.')} or newer \\(run claude update`));
  const read = (rel: string): Promise<string> => fs.readFile(new URL(rel, import.meta.url), 'utf8');
  for (const rel of ['../README.md', '../../../README.md']) assert.ok((await read(rel)).includes(`needs Claude Code ${CC_NEEDED} or newer`), rel);
  const [need, probed] = [CC_NEEDED, PROBED].map(v => Number(v.split('.')[2]));
  assert.ok(must(need, 'needed') <= must(probed, 'probed'), 'never newer than the one it was checked on');
});
