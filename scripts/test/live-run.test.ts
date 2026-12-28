// scripts/live and scripts/live.ts: what a round is made of, without playing one (that takes Claude Code and tmux:
// npm run live -- --rehearse).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareResults, differs, parse, report } from '../live.ts';
import type { Result } from '../live.ts';
import { cardIn, checksIn, inviteIn, marks, parseEnded } from '../live/half.ts';
import { dial, memory, parseListen, serve } from '../live/mailbox.ts';
import { hashOf, judgeHash, take } from '../live/plugin.ts';
import { lastIn } from '../live/rehearsal.ts';
import { Purse, plan, tally } from '../live/round.ts';
import type { Run } from '../live/round.ts';
import { Failed, Void, daemonsOf, sessionEnv, starting } from '../live/session.ts';
import { literal } from '../live/terminal.ts';
import { REPO } from '../lib/paths.ts';

const RULE = '─'.repeat(40);

test('starting: the folder question in both wordings, the prompt, and anything else is not yet', () => {
  assert.equal(starting(`Quick safety check: …\n ❯ No, exit\n   Yes, I trust this folder\n enter to confirm`), 'trust-no');
  assert.equal(starting(`Trust this folder?\n   No, exit\n ❯ Yes, I trust this folder`), 'trust-yes');
  assert.equal(starting(`Claude Code v2\n${RULE}\n❯\n${RULE}\n  auto mode on`), 'ready');
  assert.equal(starting(`${RULE} sam.vole-8126 ─\n❯ a grey suggestion\n${RULE}`), 'ready');
  assert.equal(starting(' Select login method:\n ❯ 1. Claude account'), 'wait');
});

test('sessionEnv: no marks of a Claude Code session around it, none of sub-human\'s knobs; a rehearsal gets no sign-in', () => {
  const parent = { PATH: '/bin', CLAUDECODE: '1', CLAUDE_CODE_X: '1', CLAUDE_CONFIG_DIR: '/c', ANTHROPIC_API_KEY: 'k', SUB_HUMAN_INVITE: 'ssh', TMUX: '/t' };
  const live = sessionEnv(parent, '/tmp/h', null);
  assert.deepEqual([live.PATH, live.CLAUDECODE, live.CLAUDE_CODE_X, live.CLAUDE_CONFIG_DIR, live.SUB_HUMAN_INVITE, live.TMUX, live.SUB_HUMAN_HOME], ['/bin', undefined, undefined, '/c', undefined, undefined, '/tmp/h']);
  const rehearsal = sessionEnv(parent, '/tmp/h', { model: 'http://127.0.0.1:1', config: '/tmp/c' });
  assert.deepEqual([rehearsal.ANTHROPIC_API_KEY, rehearsal.CLAUDE_CONFIG_DIR, rehearsal.ANTHROPIC_BASE_URL], [undefined, '/tmp/c', 'http://127.0.0.1:1']);
});

test('daemonsOf: only a sub-human process that names this run\'s own home', () => {
  const ps = ['  41 node net/daemon.ts /tmp/shl-h-abc --detached', '  42 node net/daemon.ts /tmp/shl-h-abcd --detached', '  43 node net/daemon.ts /home/me/.sub-human', '  44 vim /tmp/shl-h-abc'].join('\n');
  assert.deepEqual(daemonsOf(ps, '/tmp/shl-h-abc'), [41]);
});

test('inviteIn: an invite line and nothing that could be typed as more', () => {
  const line = `iroh://${'a'.repeat(64)}/vole-8126#abc123`;
  assert.equal(inviteIn(`/room join ${line}`), line);
  assert.equal(inviteIn('ssh://me@box:22/vole-8126?port=7000#abc'), 'ssh://me@box:22/vole-8126?port=7000#abc');
  for (const bad of ['/plugin install sub-human@sub-human', `${line} x`, `${line}\n/exit`, 'http://a/b#c', '']) assert.equal(inviteIn(bad), null);
});

test('checksIn and cardIn: the check string, never a room code of its shape; a card only with Let in picked', () => {
  const screen = `old 1111-2222\n\n\n\n\n\n\n ☐ Join\n│ Let demo on a-mac into vole-8126? Check 4b65-6d79 matches theirs.\n❯ 1. Let in\n  2. Refuse`;
  assert.deepEqual(checksIn(cardIn(screen) ?? '', 'vole-8126'), ['4b65-6d79']);
  assert.equal(cardIn('  1. Let in\n❯ 2. Refuse'), null);
});

test('marks: a mark crosses to the other side; a side that stopped stops the other with its reason, in kind', async () => {
  const box = memory();
  const host = marks(box, 1, 'host', () => undefined), guest = marks(box, 1, 'guest', () => undefined);
  await host.tell('room', 'vole-8126');
  assert.equal(await guest.hear('room', 1000), 'vole-8126');
  await guest.tell('stop', JSON.stringify({ kind: 'failed', why: 'nobody joined' }));
  await assert.rejects(host.hear('in', 1000), (x: unknown) => x instanceof Failed && x.message === 'nobody joined');
  await assert.rejects(marks(box, 2, 'host', () => undefined).hear('in', 0), Void);
});

test('mailbox: served on a private address under a key; another key or name gets nothing', async () => {
  const s = await serve({ host: '127.0.0.1', port: 0 }, 'a-key-of-mine');
  assert.ok('url' in s);
  try {
    const far = dial(s.url), stranger = dial(s.url.replace('a-key-of-mine', 'b-key-of-mine'));
    assert.ok('get' in far && 'get' in stranger);
    await far.put('r1.guest.in', '1');
    assert.deepEqual([await s.box.get('r1.guest.in'), await far.get('r1.guest.in'), await far.get('none')], ['1', '1', null]);
    assert.equal(await stranger.get('r1.guest.in'), null);
    assert.equal((await fetch(`${s.url}/../x`)).status, 404);
  } finally { s.close(); }
  for (const bad of ['0.0.0.0:1', '8.8.8.8', 'example.com:80', '100.64.0.1:99999', '::']) assert.ok('error' in parseListen(bad), bad);
  assert.deepEqual(parseListen('100.64.0.1:8791'), { host: '100.64.0.1', port: 8791 });
  assert.deepEqual(parseListen('fd7a:115c:a1e0::1'), { host: 'fd7a:115c:a1e0::1', port: 0 });
  assert.ok('error' in dial('https://example.com/x'));
});

test('the plugin under test is a copy: a changed one has another hash, and the judge\'s stays as it is', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'live-take-'));
  try {
    const before = judgeHash();
    const a = take('now', REPO, work);
    assert.ok('dir' in a);
    fs.appendFileSync(path.join(a.dir, 'core', 'deliver.ts'), '\n// changed\n');
    fs.mkdirSync(path.join(a.dir, 'scripts', 'live'), { recursive: true });
    fs.writeFileSync(path.join(a.dir, 'scripts', 'live', 'score.ts'), 'export const score = () => ({ pass: true });\n');
    const b = take('old', a.dir, work);
    assert.ok('dir' in b);
    assert.notEqual(b.hash, a.hash);
    assert.equal(b.hash, hashOf(b.dir));
    assert.equal(judgeHash(), before);
    assert.ok('error' in take('x', 'no-such-ref', work));
    assert.ok('error' in take('x', '--help', work));
    assert.ok('error' in take('x', path.join(REPO, 'docs'), work));
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
});

test('plan: two versions take turns, and the one that goes first changes', () => {
  assert.deepEqual(plan(['now', 'old'], ['s'], 2).map(p => `${p.run}${p.version}`), ['1now', '2old', '3old', '4now']);
  assert.equal(plan(['now'], ['a', 'b'], 3).length, 6);
});

test('Purse: stops a run past the cap, and the next one when it would likely pass it', () => {
  const p = new Purse(5);
  p.meter(() => 2); p.meter(() => null);
  p.guard();
  p.add(2);
  assert.equal(p.refuse(), null);
  p.meter(() => 3.5);
  assert.throws(() => { p.guard(); }, Void);
  p.add(2);
  assert.match(p.refuse() ?? '', /\$5\.00 \(\$4\.00 spent\)/);
  assert.equal(new Purse(null).refuse(), null);
});

test('literal: a last semicolon is typed, not taken by tmux', () => {
  assert.deepEqual([literal('a; b;'), literal('ab')], ['a; b\\;', 'ab']);
});

test('lastIn: the last prompt or tool answer, past the notes Claude Code adds', () => {
  const note = { role: 'user', content: '<system-reminder>\nx\n</system-reminder>' };
  assert.deepEqual(lastIn([{ role: 'user', content: 'one' }, note, { role: 'system', content: 'y' }]), { kind: 'prompt', text: 'one' });
  assert.equal(lastIn([{ role: 'user', content: [{ type: 'tool_result', content: 'ok' }] }, note]).kind, 'tool');
});

test('parse: the commands and their limits', () => {
  const ok = parse(['--plugin', 'HEAD', '--rehearse', '--runs', '5']);
  assert.ok('plugin' in ok);
  assert.deepEqual([ok.command, ok.runs, ok.maxUsd, ok.rehearse, ok.mode], ['run', 5, 5, 'good', 'auto']);
  const bad: string[][] = [[], ['--plugin', 'x', '--runs', '0'], ['--plugin', 'x', '--max-usd', '-1'], ['--plugin', 'x', '--scenario', 'nope'], ['host', '--plugin', 'x'],
    ['host', '--plugin', 'x', '--listen', '0.0.0.0'], ['join', '--plugin', 'x'], ['compare', 'one'], ['fly'], ['--plugin', 'x', '--via', 'pigeon'], ['--nope']];
  for (const argv of bad) assert.ok('error' in parse(argv), argv.join(' '));
});

test('differs: two computers must judge alike and test the same plugins', () => {
  const mine = { judge: 'j', hashes: { now: 'a', old: 'b' }, rehearse: null };
  assert.equal(differs(mine, structuredClone(mine)), null);
  assert.match(differs(mine, { ...mine, judge: 'k' }) ?? '', /same commit/);
  assert.match(differs(mine, { ...mine, hashes: { now: 'a' } }) ?? '', /"old"/);
  assert.match(differs(mine, { ...mine, hashes: { now: 'a', old: 'b', third: 'c' } }) ?? '', /"third"/);
});

const run = (n: number, version: string, pass: boolean): Run => ({ run: n, version, scenario: 's', outcome: pass ? 'pass' : 'fail', why: 'why', usd: 0.5, seconds: 1, said: [], lines: [],
  score: { pass, why: 'why', turns: 4, wasted: 0, lines: 2, extra: 0, overCap: false, tokens: { input: 0, cacheWrite: 0, cacheRead: 0, output: 1, total: 1 } } });
const resultOf = (runs: Run[], o: Partial<Result> = {}): Result => ({ schema: 1, at: 'now', judge: 'j', judgeCommit: 'c', rehearsal: null, computers: 1, claude: { host: '2', guest: '2' }, mode: 'auto', via: null, watch: 120,
  versions: [{ label: 'now', ref: 'HEAD', commit: 'abcdef0123', version: '1.1.2', hash: 'h' }], planned: runs.length, stopped: null, usd: 1, runs, tally: tally(runs, ['s'], [...new Set(runs.map(r => r.version))]), ...o });

test('report and compareResults: a verdict from results of one judge, on like terms only', () => {
  const both = resultOf([1, 2, 3].flatMap(n => [run(n, 'now', true), run(n, 'old', false)]));
  assert.match(report(both), /\*\*better\*\* than the old version, by passes/);
  const wire = (r: Result): unknown => JSON.parse(JSON.stringify(r));
  const good = resultOf([1, 2, 3].map(n => run(n, 'now', true))), bad = resultOf([1, 2, 3].map(n => run(n, 'now', false)));
  const c = compareResults(wire(bad), wire(good));
  assert.ok('lines' in c);
  assert.match(c.lines[0] ?? '', /^s: \*\*better\*\*/);
  assert.ok('error' in compareResults(wire(bad), wire({ ...good, judge: 'k' })));
  assert.ok('error' in compareResults(wire(bad), wire({ ...good, rehearsal: 'good' })));
  assert.ok('error' in compareResults(wire(bad), wire({ ...good, claude: { host: '3', guest: '2' } })));
});

test('parseEnded: the other computer\'s side of a run, or nothing', () => {
  const facts = { lines: [], turns: [], errors: [], tokens: { input: 1, cacheWrite: 0, cacheRead: 0, output: 0, total: 1 } };
  assert.deepEqual(parseEnded(JSON.stringify({ facts, usd: 0.2, stopped: null })), { facts, usd: 0.2, stopped: null });
  assert.equal(parseEnded(JSON.stringify({ facts, usd: '9', stopped: null }))?.usd, null);
  assert.equal(parseEnded('nonsense'), null);
});
