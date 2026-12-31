// scripts/study and scripts/study.ts: what a study counts, shows and keeps, without playing an experiment (that takes
// Claude Code and tmux: node scripts/study.ts run DIR --plugin REF --rehearse).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { forgetFolders, forgetPrompts } from '../live/traces.ts';
import { batches, onlyThese, parseBatch, usual } from '../study.ts';
import { inviteIn } from '../live/half.ts';
import { asked, howCopied } from '../study/experiment.ts';
import { PASTE, keysIn, outside, parseAct, typable, withheld } from '../study/person.ts';
import type { Act } from '../study/person.ts';
import { clean, friction, joining, milestones, parseHalf, script, tooSoon } from '../study/recording.ts';
import type { Half, Happening, What } from '../study/recording.ts';
import { factOf, factsIn, tally } from '../study/plans.ts';
import { rank, report, resultOf, sure } from '../study/report.ts';
import { parseReading, quoted } from '../study/researcher.ts';
import { added, card, link, longCode, passage, picture, selection, spot, still, stretch } from '../study/screen.ts';
import { PLANNING, SITUATIONS, isSituation, situation } from '../study/situations.ts';
import { standins } from '../study/standins.ts';

const act = (does: Act['does'], what: string, feels: Act['feels'] = 'smooth'): Act => ({ sees: 's', thinks: 't', feels, does, what, until: '' });
const at = (ms: number, side: 'host' | 'guest', what: What): Happening => ({ at: ms, side, ...what });
const half = (side: 'host' | 'guest', name: string, happenings: Happening[]): Half => ({ side, name, end: 'done', why: 'it works', happenings, turns: 1, tokens: 10, usd: { claude: 0.2, person: 0.1 }, broke: null });

test('the usual order: every situation before any comes again, and then with another pair', () => {
  const names = Object.keys(SITUATIONS), n = names.length, all = usual(2 * n, () => true);
  assert.deepEqual(new Set(all.slice(0, n).map(x => x.situation)), new Set(names));
  assert.ok(all.slice(n).every((x, i) => x.situation === all[i]?.situation && x.host !== all[i].host && x.look !== all[i].look && x.columns !== all[i].columns));
  assert.ok(usual(9, s => situation(s).installs === undefined).every(x => situation(x.situation).installs === undefined));
  assert.deepEqual(usual(3, () => false), []);
});

test('--only: situations by name, or the six where two people plan together, and a name nobody knows is refused', () => {
  assert.deepEqual([onlyThese(undefined), onlyThese('planning'), onlyThese('install,wrap-up')], [null, PLANNING, ['install', 'wrap-up']]);
  assert.ok(PLANNING.every(s => situation(s).plans) && 'error' in (onlyThese('planing') ?? {}));
  assert.deepEqual(batches(16, PLANNING.length).map(b => b.size), [6, 2, 6, 2]);
});

test('a batch file: numbered on from what is there, and refused with the reason', () => {
  const got = parseBatch([{ situation: 'cut-link', host: 'ann', guest: 'fay', columns: 80, goals: { host: 'g' } }], 17);
  assert.deepEqual(got, [{ id: 17, situation: 'cut-link', host: 'ann', guest: 'fay', columns: 80, goals: { host: 'g' } }]);
  for (const bad of [[{ situation: 'x', host: 'ann', guest: 'fay' }], [{ situation: 'install', host: 'ann', guest: 'ann' }], []]) assert.ok('error' in parseBatch(bad, 1));
});

test('screen: finding words, marking a stretch over lines, and what a terminal itself would copy', () => {
  const s = 'a line\n  Send this: /room join x://abc\n  def and more\n[ Invite someone ]';
  assert.deepEqual(spot(s, '[ Invite someone ]'), { row: 4, column: 3 });
  assert.equal(spot(s, 'not there'), null);
  const m = stretch(s, '/room join', 'def');
  assert.ok(m);
  assert.equal(selection(s, m), '/room join x://abc\n  def');
  assert.equal(longCode(`/room join ${'a'.repeat(50)}`), 'a'.repeat(50));
});

test('copying from a chat: marked by how it begins and ends, over line ends, as a chat app lets anyone', () => {
  const word = 'a1'.repeat(38) + 'z', sent = `Join me: /room join iroh://${'ab'.repeat(32)}/crane-\n  6773#${word} when you can`;
  const whole = `/room join iroh://${'ab'.repeat(32)}/crane-\n  6773#${word}`;
  assert.equal(passage(sent, '/room join', word.slice(-12)), whole);
  assert.equal(passage(sent, `/room join iroh://${'ab'.repeat(32)}/crane-6773#${word}`, ''), whole, 'typed as one line');
  assert.equal(passage(sent, `/room join iroh://${'ab'.repeat(32)}/crane-6773#${word.replace('a1a1a1a1a1a1a1a1a1', 'a1a1')}`, ''), whole, 'a slip in the middle of a long link');
  assert.equal(passage(sent, '/room join iroh:// … a1a1z', ''), whole);
  assert.deepEqual([passage(sent, 'not there', ''), passage(sent, '/room join', 'nor this')], [null, null]);
  assert.equal(howCopied('copy', 'classic', whole), 'marked on the screen, copied by the terminal; a line end is inside the link');
  assert.equal(howCopied('press', 'classic', whole.replace('\n  ', '')), 'with sub-human\'s button');
  assert.equal(howCopied('copy_chat', 'fullscreen', '/room join iroh://ab'), 'from the chat; the link isn\'t whole');
});

test('a short invite is found, copied whole, never typed by hand, and cut in what is kept', () => {
  const invite = 'crane-6773-7f3kq0z9mva2c4x8n1b5d6w0rt', at0 = `/room join ${invite}`;
  assert.deepEqual([inviteIn(at0), inviteIn(`${at0}9`), inviteIn('/room join crane-6773')], [invite, null, null]);
  assert.equal(howCopied('copy_chat', 'classic', at0), 'from the chat');
  assert.equal(howCopied('copy_chat', 'classic', at0.slice(0, -14)), 'from the chat; the link isn\'t whole');
  assert.equal(longCode(at0), invite);
  assert.equal(longCode('add mcp__sub-human__plan to src/orders/list.js for ann-reyes'), null);
  assert.equal(clean(`Send ${at0} now`), 'Send /room join crane-6773-7f3k… now');
  assert.ok(typable(at0, false));
  assert.deepEqual(milestones([at(1, 'host', { kind: 'chat', text: `use ${at0}` })]), { start: 0, sent: 1 });
});

test('plans: what the room itself holds goes into the recording once, and is counted beside what people believed', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-')), room = path.join(home, 'rooms', 'vole-8126');
  try {
    fs.mkdirSync(path.join(room, 'plans'), { recursive: true });
    fs.writeFileSync(path.join(room, 'plans', 'abc.md'), '# Friday\n- lunch\n');
    const log = [{ kind: 'joined', from: 'ann' }, { kind: 'plan', from: 'ann', by: 'system', name: 'friday', version: 1, hash: 'abc' }, { kind: 'plan', from: 'ann', name: 'friday', version: 2, hash: '../../x' },
      { kind: 'plan_ask', from: 'ann', by: 'claude', name: 'friday', version: 2, people: ['bob'] }, { kind: 'plan_answer', from: 'bob', by: 'person', name: 'friday', version: 2, answer: 'agree' },
      { kind: 'decision', from: 'bob', name: 'friday', version: 2, agreed: ['bob'], changes: [] }, { kind: 'task', from: 'bob', task: { title: 'lunch', status: 'claimed', owner: 'bob', plan: { name: 'friday', version: 2 } } }];
    fs.writeFileSync(path.join(room, 'log.jsonl'), log.map(l => JSON.stringify(l)).join('\n'));
    const facts = factsIn(home);
    assert.deepEqual(facts.map(f => [f.did, f.who, f.said]), [['stored', 'ann', '# Friday\n- lunch\n'], ['stored', 'ann', ''], ['asked', 'ann', 'bob'], ['agreed', 'bob', ''], ['all agreed', 'bob', 'bob'], ['task', 'bob', 'lunch [claimed, bob\'s]']]);
    assert.deepEqual(tally(facts), { plans: 1, versions: 2, asked: 1, changes: 0, agreed: ['friday v2'] });
    assert.equal(factOf({ kind: 'plan_answer', from: 'bob', name: 'friday', version: 1, answer: 'changes', note: 'a longer lunch' }, () => '')?.did, 'wants changes');
    const both = (['host', 'guest'] as const).map(s => half(s, s, facts.map((fact, i) => at(60_000 * i, s, { kind: 'room', fact }))));
    assert.deepEqual(parseHalf(JSON.parse(JSON.stringify(both[1]))), both[1]);
    assert.match(script(both), /^\[0:00\] \(the room's own record\) ann stored plan "friday" v1, which reads:\n {4}# Friday\n {4}- lunch\n[^]*ann's Claude asked, bob/);
    assert.equal(script(both).match(/all agreed/g)?.length, 1);
    const r = resultOf({ id: 3, situation: 'plan-together', host: 'ann', guest: 'bob' }, both, { at: '', plugin: '1.2.0', hash: 'h', study: 's', claude: 'c', model: 'm', computers: 1 });
    assert.match(report([r], [], { themes: [], next: [] }), /\| 3 \| plan-together \| 1 \| 2 \| 1 \| 0 \| friday v2 \| 4 \| 2 of 2 \|/);
  } finally { fs.rmSync(home, { recursive: true }); }
});

test('batches: every situation, then what was found, then both again; a small study still follows up', () => {
  assert.deepEqual(batches(50, 15), [{ kind: 'all', size: 15 }, { kind: 'follow', size: 10 }, { kind: 'all', size: 15 }, { kind: 'follow', size: 10 }]);
  for (const n of [1, 8, 33, 50, 60]) assert.equal(batches(n, 15).reduce((sum, b) => sum + b.size, 0), n);
  assert.deepEqual(parseBatch([{ id: 31, situation: 'wrap-up', host: 'ann', guest: 'fay', look: 'fullscreen' }], 1), [{ id: 31, look: 'fullscreen', situation: 'wrap-up', host: 'ann', guest: 'fay' }]);
});

test('screen: a spinner and a clock are no change; new lines show once; a card is a list with one choice picked', () => {
  assert.equal(still('✻ Baking… (3s · 12 tokens)\nhello 4'), still('✽ Baking… (9s · 90 tokens)\nhello 5'));
  assert.deepEqual(added('one\ntwo', 'one\ntwo\n  three\n──────────────'), ['  three']);
  const q = '────────────\n  Ask · Join\n  Let bob on a-mac into vole-8126?\n  Check 1111-2222 matches theirs.\n  ❯ 1. Let in\n    2. Refuse';
  assert.ok(card(q) && !card('❯ hello'));
  assert.equal(asked(q), 'Let bob on a-mac into vole-8126? Check 1111-2222 matches theirs.');
});

test('person: keys a keyboard has, and only what is safe to type on someone\'s own computer', () => {
  assert.deepEqual(keysIn('ctrl+x then tab'), ['C-x', 'Tab']);
  assert.deepEqual([keysIn('hyper+q'), keysIn('')], [null, null]);
  for (const ok of ['add an order', '/room join iroh://x/vole-1#y', '/exit', '/sub-human:room']) assert.ok(typable(ok, false), ok);
  for (const no of ['!rm -rf x', '/config', '/login', '/plugin install sub-human@sub-human', '/permissions']) assert.ok(!typable(no, false), no);
  assert.ok(typable('/plugin install sub-human@sub-human', true) && !typable('/plugin install other@place', true));
  assert.equal(parseAct({ does: 'fly', feels: 'smooth' }), null);
});

const joined: Half[] = [
  half('host', 'Ann', [at(1000, 'host', { kind: 'act', act: act('type', '/room'), came: '' }), at(2000, 'host', { kind: 'line', text: 'You opened room vole-8126 as ann. Others type /room.' }),
    at(3000, 'host', { kind: 'chat', text: 'use /room join iroh://ab/vole-8126#xyz' }), at(9000, 'host', { kind: 'card', text: 'Let bob on x into vole-8126?' })]),
  half('guest', 'Bob', [at(4000, 'guest', { kind: 'act', act: act('chat', 'where does this go?', 'confused'), came: '' }), at(5000, 'guest', { kind: 'line', text: 'Nobody joined. Type /room join LINE, the line the host sent you.' }),
    at(6000, 'guest', { kind: 'line', text: 'Tell the host: 1111-2222. Waiting to be let into vole-8126…' }), at(7000, 'guest', { kind: 'act', act: act('wait', '10'), came: '' }),
    at(12_000, 'guest', { kind: 'line', text: 'You\'re in vole-8126 as bob.' }), at(17_000, 'guest', { kind: 'act', act: act('done', 'in'), came: '' })]),
];

test('friction: steps, waits, dead ends, questions and bad moments are counted from what happened', () => {
  const [host, guest] = joined;
  assert.ok(host && guest);
  assert.deepEqual(friction(host), { steps: 1, commands: 1, asks: 1, waited: 0, words: 9, deadEnds: 0, lookups: 0, unhappy: 0 });
  const g = friction(guest);
  assert.deepEqual([g.steps, g.waited, g.deadEnds, g.lookups, g.unhappy], [1, 10, 1, 1, 1]);
  assert.deepEqual(milestones(joined.flatMap(h => h.happenings)), { start: 0, room: 2000, sent: 3000, dialled: 6000, asked: 9000, in: 12_000 });
});

test('a recording crosses to the other computer whole, reads in order, and holds no names of this one', () => {
  assert.deepEqual(parseHalf(JSON.parse(JSON.stringify(joined[1]))), joined[1]);
  assert.equal(parseHalf({ side: 'neither' }), null);
  const lines = script(joined).split('\n');
  assert.ok(lines[0]?.startsWith('[0:01] ANN sees') && lines.at(-1)?.includes('BOB (smooth) does done'));
  assert.equal(clean(`${os.homedir()}/x at 100.64.1.2 #${'a'.repeat(40)}`), '~/x at an-address #aaaaaa…');
});

test('researchers: a note counts only with words from the recording, a problem only with such a note', () => {
  const recording = '[0:06] BOB screen | ∷ sub-human: Tell the host: 1111-2222.\n[0:06] BOB screen |   Waiting to be let in';
  assert.ok(quoted(recording, 'Tell the host: 1111-2222.') && !quoted(recording, 'Tell the guest now'));
  const r = parseReading({ notes: [{ quote: 'Tell the host: 1111-2222.', side: 'Bob', saw: 'a code' }, { quote: 'words nobody said here', side: 'Bob', saw: 'x' }],
    problems: [{ title: 'a code to pass on', area: 'join', notes: [1], cost: 2, thinks: 'w', ideal: 'none' }, { title: 'made up', area: 'join', notes: [2], cost: 3, thinks: 'w', ideal: 'i' }], well: [] }, recording, '1a');
  assert.deepEqual([r.notes.length, r.dropped, r.problems.map(p => p.id)], [1, 1, ['1a.p1']]);
});

test('themes: sessions are counted from the notes, by both researchers or one, and the costliest comes first', () => {
  const problem = (id: string, cost: number): { id: string, title: string, area: string, notes: string[], cost: number, thinks: string, ideal: string } => ({ id, title: id, area: 'join', notes: [`${id}.n`], cost, thinks: '', ideal: '' });
  const one = (session: number, reader: string, cost: number): Parameters<typeof rank>[1][number] => ({ session, usd: 0, dropped: 0, well: [], problems: [problem(`${session}${reader}.p1`, cost)], notes: [{ id: `${session}${reader}.p1.n`, quote: `said in ${session}${reader}`, side: 'Bob', saw: '' }] });
  const reads = [one(1, 'a', 1), one(1, 'b', 2), one(2, 'a', 3), one(3, 'a', 1)];
  const theme = (title: string, problems: string[]): Parameters<typeof rank>[0][number] => ({ title, area: 'join', problems, change: 'c', ideal: 'i', doubt: 'd' });
  const themes = [theme('small', ['3a.p1']), theme('big', ['1a.p1', '1b.p1', '2a.p1'])];
  const ranked = rank(themes, reads);
  assert.deepEqual(ranked.map(r => [r.title, r.sessions, r.both, r.cost, sure(r)]), [['big', [1, 2], 1, 5, 'low'], ['small', [3], 0, 1, 'low']]);
  const result = resultOf({ id: 1, situation: 'first-invite', host: 'ann', guest: 'bob' }, joined, { at: '', plugin: '1.1.3', hash: 'h', study: 's', claude: 'c', model: 'm', computers: 1 });
  assert.deepEqual([result.seconds, result.broke, Math.round(result.usd * 10)], [17, null, 6]);
  assert.match(report([result], reads, { themes, next: [] }), /\| first-invite \| 1 \| 2 of 2 \| 0 \| 0\.2 \|[^]*### 1\. big[^]*Seen in 2 of 1/);
});

test('situations: each card gives a goal and never names a command but /room itself', () => {
  for (const name of Object.keys(SITUATIONS).filter(isSituation)) {
    const { host, guest } = situation(name).cards;
    for (const c of [host, guest]) assert.ok(!/\/room \w|let in|check string|paste/i.test(c.goal), name);
  }
});

test('ways out: pasting is the study\'s own, and keys, mentions and pages that lead to the rest of the computer go nowhere', () => {
  for (const key of ['ctrl+v', 'cmd+v', 'ctrl+shift+v', 'shift+insert', '^v', 'alt+v']) assert.deepEqual(keysIn(key), [PASTE], key);
  assert.deepEqual(keysIn('ctrl+v enter'), [PASTE, 'Enter']);
  assert.deepEqual(['ctrl+g', 'ctrl+r', 'ctrl+z', 'ctrl+x', 'ctrl+c'].map(k => withheld(keysIn(k)?.[0] ?? '')), [true, true, true, false, false]);
  for (const s of ['look at @~/notes.md', '@/etc/hosts', '@../x', 'see /Users/me/a.png']) assert.ok(outside(s) && !typable(s, false), s);
  for (const s of ['look at @README.md', 'add /orders to the api', 'ann@example.com']) assert.ok(!outside(s), s);
  assert.ok(link('❯ Open homepage') && link('https://github.com/x/y') && !link('❯ 1. Let in') && !link('iroh://ab/vole-1#x'));
  assert.ok(picture('❯ [Image #1] hello') && !picture('an image'));
});

test('stand-ins: copies land in the study\'s own file, reads come from it, and what would open something only leaves a note', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'standins-'));
  try {
    const s = standins(dir), run = (cmd: string, input = ''): { status: number | null, out: string } => { const r = spawnSync('/bin/sh', ['-c', cmd], { env: s.env, input, encoding: 'utf8' }); return { status: r.status, out: r.stdout }; };
    for (const copy of ['pbcopy', 'xclip -selection clipboard', 'xsel --clipboard --input', 'wl-copy']) { run(copy, copy); assert.equal(s.copied(), copy); }
    assert.deepEqual(s.called(), []);
    for (const paste of ['pbpaste', 'xclip -selection clipboard -o', 'xsel --clipboard --output', 'wl-paste --no-newline']) assert.equal(run(paste).out, 'wl-copy', paste);
    assert.equal(run('xclip -selection clipboard -t image/png -o').status, 1);
    assert.equal(run('open https://example.com').status, 1);
    assert.equal(run('osascript -e "the clipboard"').status, 1);
    assert.ok(s.called().includes('open https://example.com') && run('$EDITOR x').status === 1);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('finished too soon: a join is under way until sub-human says they are in or it says no, whatever someone believes', () => {
  const tell = 'Tell the host: 1111-2222. Waiting to be let into vole-8126…', isIn = 'You\'re in vole-8126 as bob.';
  assert.deepEqual([[], [tell], [tell, isIn], [tell, 'Nobody joined. It expired.'], [tell, isIn, tell]].map(joining), [false, true, false, false, true]);
  assert.deepEqual(tooSoon(joined.flatMap(h => h.happenings)), []);
  const early = joined.flatMap(h => h.happenings.map(x => (x.kind === 'act' && x.act.does === 'done' ? { ...x, at: 11_000 } : x)));
  assert.deepEqual(tooSoon(early), ['guest']);
  assert.deepEqual(tooSoon(early.filter(x => x.kind !== 'line')), ['guest']);
});

test('traces: only this session\'s prompts and this study\'s folders go; a busy file is left as it is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'traces-'));
  try {
    const history = path.join(dir, 'history.jsonl'), config = path.join(dir, '.claude.json');
    const mine = '{"display":"about session-1","sessionId":"other"}';
    fs.writeFileSync(history, `${mine}\n{"display":"x","sessionId":"session-1"}\n`);
    fs.writeFileSync(config, JSON.stringify({ theme: 'dark', projects: { '/tmp/work-1/1-host': {}, '/home/me': { a: 1 } } }), { mode: 0o600 });
    assert.ok(forgetPrompts(dir, 'session-1') && forgetFolders(config, '/tmp/work-1'));
    assert.equal(fs.readFileSync(history, 'utf8'), `${mine}\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')), { theme: 'dark', projects: { '/home/me': { a: 1 } } });
    assert.equal(fs.statSync(config).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['.claude.json', 'history.jsonl']);
    assert.ok(forgetFolders(path.join(dir, 'none.json'), '/tmp/work-1'));
  } finally { fs.rmSync(dir, { recursive: true }); }
});
