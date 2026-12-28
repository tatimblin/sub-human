// scripts/live: reading a session's record, judging a run and comparing two versions. No Claude Code, no tmux.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facts, parseFacts, rows } from '../live/transcript.ts';
import type { Facts } from '../live/transcript.ts';
import { ASKED, TOLD, portQuestion } from '../live/scenarios/port-question.ts';
import { chance, compare, median, score, summarize } from '../live/score.ts';
import type { Score, Summary } from '../live/score.ts';
import { pick } from '../live/scenarios/index.ts';

let clock = Date.parse('2026-01-01T00:00:00Z');
const row = (o: object): object => ({ timestamp: new Date(clock += 1000).toISOString(), ...o });
const drew = (text: string): object => row({ type: 'system', subtype: 'informational', content: `sub-human: ${text}` });
const person = (content: unknown): object => row({ type: 'user', message: { role: 'user', content }, origin: { kind: 'human' } });
const wake = (text: string): object => row({ type: 'user', message: { role: 'user', content: `[room vole-8126 · demo's Claude, to you]\n${text}` }, origin: { kind: 'plugin' } });
const usage = { input_tokens: 1, cache_creation_input_tokens: 20, cache_read_input_tokens: 300, output_tokens: 4 };
const says = (id: string, text: string): object => row({ type: 'assistant', message: { id, content: [{ type: 'text', text }], usage } });
const uses = (id: string, name: string, input: object): object => row({ type: 'assistant', message: { id, content: [{ type: 'tool_use', name, input }], usage } });
const result = (): object => row({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } });
const read = (...r: object[]): Facts => facts(rows(r.map(x => JSON.stringify(x)).join('\n')));

test('facts: prompts, wakes, Claude\'s words and tools, the plugin\'s lines; one answer\'s tokens once', () => {
  const f = read(
    drew('You\'re in vole-8126 as demo.'),
    row({ type: 'system', subtype: 'informational', content: 'another: line' }),
    person('hello'), says('m1', 'Let me ask.'), uses('m1', 'SendMessage', { to: 'demo.vole-8126' }), result(), says('m2', 'Asked.'),
    row({ type: 'user', isMeta: true, message: { content: 'a hidden note' } }),
    row({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }),
    wake('Port 1.'),
  );
  assert.deepEqual(f.lines.map(l => l.text), ['You\'re in vole-8126 as demo.']);
  assert.deepEqual(f.turns.map(t => [t.by, t.said.map(s => s.text), t.tools.map(x => x.name), t.ended]),
    [['person', ['Let me ask.', 'Asked.'], ['SendMessage'], true], ['plugin', [], [], false]]);
  assert.deepEqual(f.tokens, { input: 2, cacheWrite: 40, cacheRead: 600, output: 8, total: 650 });
});

test('facts: a wake is told by its text where the record names no origin; a subagent\'s tokens count, its words don\'t', () => {
  const f = read(
    row({ type: 'user', message: { content: '[room vole-8126 · sam, to you]\nhi' } }),
    row({ type: 'assistant', isSidechain: true, message: { id: 's1', content: [{ type: 'text', text: '4015' }], usage } }),
  );
  assert.equal(f.turns[0]?.by, 'plugin');
  assert.deepEqual(f.turns[0].said, []);
  assert.equal(f.tokens.total, 325);
});

test('facts: nothing before `since` counts, a half-written last line is no row, an API error is kept apart', () => {
  const all = [person('early'), says('m1', 'early'), person('late'), row({ type: 'assistant', isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'limit reached' }] } })];
  const late = facts(all, clock - 1000);
  assert.deepEqual([late.turns.length, late.turns[0]?.prompt, late.tokens.total, late.errors], [1, 'late', 0, ['limit reached']]);
  assert.equal(rows('{"a":1}\n{"b":').length, 1);
});

test('parseFacts: another computer\'s facts are checked, and anything else in them dropped', () => {
  const f = read(person('hi'), says('m1', 'hello'));
  const raw: unknown = JSON.parse(JSON.stringify({ ...f, run: 'rm -rf /' }));
  assert.deepEqual(parseFacts(raw), f);
  assert.equal(parseFacts({ turns: [] }), null);
  assert.equal(parseFacts({ lines: [], turns: [{ said: [{ text: 5 }] }], tokens: { input: -1, output: 'x' } })?.tokens.total, 0);
});

const asks = [person(ASKED), uses('h1', 'SendMessage', { message: 'which port?' }), drew('to demo\'s Claude: which port?'), result(), says('h2', 'I\'ll pass it on.')];
const told = [person(TOLD), says('g1', 'Noted: 4015.')];
const replies = (tool: string): object[] => [...told, wake('which port?'), uses('g2', tool, { text: 'port 4015' }), drew('to sam\'s Claude: 4015'), result(), says('g3', 'Answered.')];
const MSG = 'SendMessage', POST = 'mcp__sub-human__share';

test('port-question passes only when the host\'s own Claude says the port with no further prompt', () => {
  const good = score(portQuestion, read(...asks, wake('port 4015'), says('h3', 'It listens on port 4015.')), read(...replies(MSG)));
  assert.deepEqual([good.pass, good.wasted, good.extra, good.turns, good.lines], [true, 0, 0, 4, 2]);
  assert.match(good.why, /gave the answer itself; it came back as a message$/);
  assert.match(score(portQuestion, read(...asks, wake('port 4015'), says('h3', '4015')), read(...replies(POST))).why, /as a post to the room$/);
  const nudged = score(portQuestion, read(...asks, person('well?'), says('h3', '4015')), read(...replies(MSG)));
  assert.equal(nudged.pass, false);
  const wrong = score(portQuestion, read(...asks, wake('port'), says('h3', 'It is 40150.')), read(...replies(MSG)));
  assert.equal(wrong.pass, false);
});

test('port-question: a failure says how far the answer got', () => {
  const cases: [Facts, Facts, RegExp][] = [
    [read(...asks, drew('demo\'s Claude: port 4015')), read(...replies(POST)), /a post to the room, drawn as a sub-human line that didn't wake/],
    [read(...asks, wake('port 4015'), says('h3', 'Good.')), read(...replies(MSG)), /a message and woke the host's Claude, which didn't pass it on/],
    [read(...asks), read(...replies(MSG)), /never reached the host/],
    [read(...asks), read(...told, wake('which port?'), says('g2', 'It is 4015.')), /sent no answer back/],
    [read(...asks), read(...told), /never woke the guest/],
    [read(person(ASKED), says('h1', 'I can\'t.')), read(...told), /never asked/],
  ];
  for (const [host, guest, why] of cases) {
    const s = score(portQuestion, host, guest);
    assert.equal(s.pass, false);
    assert.match(s.why, why);
  }
});

test('score: turns and plugin lines beyond a perfect run\'s are waste, and more than six lines a person is over the cap', () => {
  const extra = Array.from({ length: 6 }, (_, i) => drew(`line ${i}`));
  const s = score(portQuestion, read(...asks, ...extra, wake('4015'), says('h3', '4015'), wake('thanks'), says('h4', 'Fine.')), read(...replies(MSG)));
  assert.deepEqual([s.pass, s.wasted, s.extra, s.overCap], [true, 1, 6, true]);
  assert.deepEqual(score(portQuestion, read(), read(), '/room opened no room').why, '/room opened no room');
});

const sum = (passes: number, runs: number, o: Partial<Summary> = {}): Summary => ({ runs, voids: 0, passes, wasted: Array<number>(runs).fill(0), extra: Array<number>(runs).fill(0), tokens: Array<number>(runs).fill(100), ...o });

test('compare: passes decide first, and only when luck is unlikely; few runs decide nothing', () => {
  assert.equal(compare(sum(3, 3), sum(0, 3)).verdict, 'better');
  assert.equal(compare(sum(0, 3), sum(3, 3)).verdict, 'worse');
  assert.equal(compare(sum(3, 3), sum(2, 3)).verdict, 'unclear');
  assert.equal(compare(sum(3, 3, { tokens: [1, 1, 1] }), sum(2, 3)).verdict, 'unclear'); // cheaper settles no doubt about passes
  assert.equal(compare(sum(2, 2), sum(0, 2)).verdict, 'unclear');
  assert.equal(compare(sum(0, 0), sum(3, 3)).verdict, 'unclear');
});

test('compare: with equal passes, the next count decides when every run of one beats every run of the other', () => {
  const by = (now: Partial<Summary>, old: Partial<Summary>): string[] => { const c = compare(sum(3, 3, now), sum(3, 3, old)); return [c.verdict, c.by]; };
  assert.deepEqual(by({ wasted: [0, 0, 0] }, { wasted: [1, 2, 1] }), ['better', 'wasted turns']);
  assert.deepEqual(by({ wasted: [0, 1, 0] }, { wasted: [1, 2, 1] }), ['same', 'no count differs clearly']);
  assert.deepEqual(by({ extra: [2, 2, 2], tokens: [1, 1, 1] }, {}), ['worse', 'extra lines']);
  assert.deepEqual(by({ tokens: [90, 92, 94] }, {}), ['better', 'tokens']);
  assert.deepEqual(by({}, {}), ['same', 'no count differs clearly']);
});

test('compare: tokens a few in a thousand apart are the same, however cleanly they split', () => {
  // the first live round: every run passed, and 1.1.3 was called worse than 1.1.2 for 0.25% more tokens
  const c = compare(sum(3, 3, { tokens: [396_100, 395_400, 396_000] }), sum(3, 3, { tokens: [395_100, 395_000, 395_300] }));
  assert.deepEqual([c.verdict, c.tokens], ['same', 'same']);
  assert.equal(compare(sum(3, 3, { tokens: [430_000, 431_000, 429_000] }), sum(3, 3, { tokens: [395_000, 395_000, 395_000] })).tokens, 'worse');
});

test('chance: Fisher\'s one-sided test', () => {
  assert.ok(Math.abs(chance(3, 3, 0, 3) - 1 / 20) < 1e-9);
  assert.ok(Math.abs(chance(3, 3, 2, 3) - 1 / 2) < 1e-9);
  assert.equal(chance(0, 3, 0, 3), 1);
});

test('summarize and median: void runs are counted apart', () => {
  const s: Score = { ...score(portQuestion, read(), read()), pass: true, wasted: 2 };
  assert.deepEqual(summarize([s], 1), { runs: 1, voids: 1, passes: 1, wasted: [2], extra: [0], tokens: [0] });
  assert.deepEqual([median([3, 1, 2]), median([4, 1, 2, 3]), median([])], [2, 2.5, 0]);
});

test('pick: all scenarios, or the ones named; an unknown one lists the known', () => {
  const all = pick(null);
  assert.ok(Array.isArray(all) && all.some(s => s.name === 'port-question'));
  const bad = pick(['nope']);
  assert.ok('error' in bad);
  assert.match(bad.error, /port-question/);
});
