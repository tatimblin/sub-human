// scripts/study and scripts/study.ts: what a study counts, shows and keeps, without playing an experiment (that takes
// Claude Code and tmux: node scripts/study.ts run DIR --plugin REF --rehearse).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { parseBatch, usual } from '../study.ts';
import { asked } from '../study/experiment.ts';
import { keysIn, parseAct, typable } from '../study/person.ts';
import type { Act } from '../study/person.ts';
import { clean, friction, milestones, parseHalf, script } from '../study/recording.ts';
import type { Half, Happening, What } from '../study/recording.ts';
import { rank, report, resultOf, sure } from '../study/report.ts';
import { parseReading, quoted } from '../study/researcher.ts';
import { added, card, longCode, selection, spot, still, stretch } from '../study/screen.ts';
import { SITUATIONS, isSituation, situation } from '../study/situations.ts';

const act = (does: Act['does'], what: string, feels: Act['feels'] = 'smooth'): Act => ({ sees: 's', thinks: 't', feels, does, what, until: '' });
const at = (ms: number, side: 'host' | 'guest', what: What): Happening => ({ at: ms, side, ...what });
const half = (side: 'host' | 'guest', name: string, happenings: Happening[]): Half => ({ side, name, end: 'done', why: 'it works', happenings, turns: 1, tokens: 10, usd: { claude: 0.2, person: 0.1 }, broke: null });

test('the usual order: every situation before any comes again, and then with another pair', () => {
  const all = usual(32, () => true), names = Object.keys(SITUATIONS);
  assert.deepEqual(new Set(all.slice(0, 16).map(x => x.situation)), new Set(names));
  assert.ok(all.slice(16).every((x, i) => x.situation === all[i]?.situation && x.host !== all[i].host));
  assert.ok(usual(9, s => situation(s).installs === undefined).every(x => situation(x.situation).installs === undefined));
  assert.deepEqual(usual(3, () => false), []);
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
  assert.match(report([result], reads, { themes, next: [] }), /\| first-invite \| 1 \| 2 of 2 \| 0\.2 \|[^]*### 1\. big[^]*Seen in 2 of 1/);
});

test('situations: each card gives a goal and never names a command but /room itself', () => {
  for (const name of Object.keys(SITUATIONS).filter(isSituation)) {
    const { host, guest } = situation(name).cards;
    for (const c of [host, guest]) assert.ok(!/\/room \w|let in|check string|paste/i.test(c.goal), name);
  }
});
