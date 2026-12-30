import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Entry, Envelope, RoomState } from './entries.js';
import { EMPTY, asRoom } from './fold.js';
import { DIGEST_MAX, digest, since } from './digest.js';
import { tokens } from './deliver.js';

type Body = Entry extends infer E ? E extends Entry ? Omit<E, keyof Envelope> & Partial<Envelope> & { from: string } : never : never;
let n = 0;
const e = (b: Body): Entry => { n++; return { seq: n, id: `e${n}`, at: n, prev: '', by: 'claude', machine: 'm', ...b }; };
const HOUR = 3_600_000;
const o = { code: 'vole-8126', since: 0, now: 26 * HOUR };
const room = (plans: RoomState['plans'] = []): RoomState => ({ ...asRoom(EMPTY), members: [{ name: 'ann', machines: ['m'], since: 1, kicked: false }], plans });

test('ranked by why it bears on me: for me first, then plans, findings and posts, tasks at their last state; work only counted (R16b)', () => {
  const entries = [
    ...Array.from({ length: 20 }, (_, i) => e({ kind: 'activity', from: 'bob', by: 'system', event: 'test', text: `npm test ${i}`, ok: i !== 7 })),
    e({ kind: 'activity', from: 'bob', by: 'system', event: 'commit', text: 'add invoices' }),
    e({ kind: 'finding', from: 'carol', text: 'amountDue is tax-inclusive' }),
    e({ kind: 'task', from: 'bob', by: 'system', task: { n: 3, title: 'PDF', status: 'claimed', addedBy: 'ann', owner: 'bob', blockedBy: [] } }),
    e({ kind: 'task', from: 'bob', by: 'system', task: { n: 3, title: 'PDF', status: 'done', addedBy: 'ann', owner: 'bob', blockedBy: [] } }),
    e({ kind: 'post', from: 'carol', by: 'person', text: 'lunch?' }),
    e({ kind: 'post', from: 'bob', by: 'person', text: 'ann, can you look at the refunds plan?' }),
    e({ kind: 'plan', from: 'bob', by: 'person', name: 'refunds', version: 1, hash: 'r1', base: 0, scope: 'group' }),
    e({ kind: 'finding', from: 'ann', text: 'my own, from my other machine' }),
  ];
  const state = room([{ name: 'refunds', scope: 'group', versions: [{ version: 1, hash: 'r1', base: 0, from: 'bob', at: 1, asked: ['ann'], answers: [] }] }]);
  const d = digest(state, entries, 'ann', o);
  assert.ok(d);
  assert.equal(d.count, 26);
  assert.equal(d.line, '26 updates in vole-8126 since you were last here, 26 hours ago · /room news');
  assert.deepEqual(d.text.split('\n'), [
    'Since you were last here, 26 hours ago: 26 updates in room vole-8126 from bob, carol, most bearing on you first.',
    'For you:',
    '- plan refunds version 1 waits on your answer',
    '- bob: ann, can you look at the refunds plan?',
    'Plans and decisions:',
    '- bob shared plan refunds version 1',
    'Findings and posts, newest first:',
    '- carol: lunch?',
    "- carol's Claude: amountDue is tax-inclusive",
    'Tasks now:',
    '- #3 PDF: done (bob)',
    'Work:',
    '- bob: 1 commit, 20 test runs (1 failed, last: npm test 7)',
  ]);
});

test('a decision on a plan I wrote is for me; one on another plan is a plan line', () => {
  const state = room([{ name: 'mine', scope: 'group', versions: [{ version: 1, hash: 'm', base: 0, from: 'ann', at: 1, asked: [], answers: [] }] }]);
  const d = digest(state, [
    e({ kind: 'decision', from: 'bob', by: 'system', name: 'mine', version: 1, agreed: ['bob'], changes: [] }),
    e({ kind: 'decision', from: 'bob', by: 'system', name: 'theirs', version: 2, agreed: [], changes: ['carol'] }),
  ], 'ann', o);
  assert.ok(d);
  const lines = d.text.split('\n');
  assert.ok(lines.indexOf('- plan mine version 1 was decided: agreed by bob') < lines.indexOf('Plans and decisions:'));
  assert.ok(lines.includes('- plan theirs version 2 was decided: changes asked by carol'));
});

test('nothing from a colleague is no digest: my own entries, joins and answers count for nothing', () => {
  assert.equal(digest(room(), [
    e({ kind: 'finding', from: 'ann', text: 'mine' }),
    e({ kind: 'joined', from: 'bob', by: 'system' }),
    e({ kind: 'plan_answer', from: 'bob', by: 'person', name: 'x', version: 1, answer: 'agree' }),
  ], 'ann', o), null);
});

test('bounded at about 400 tokens, the least bearing cut first; a copy that starts late says so (R15a)', () => {
  const many = Array.from({ length: 80 }, (_, i) => e({ kind: 'finding', from: 'bob', text: `finding ${i} ${'x'.repeat(150)}` }));
  const d = digest(room(), [...many, e({ kind: 'post', from: 'carol', by: 'person', to: 'ann', text: 'call me' })], 'ann', { ...o, partial: true });
  assert.ok(d);
  assert.ok(d.text.length <= DIGEST_MAX && tokens(d.text) <= 450, `${d.text.length}`);
  assert.match(d.text, /^Since you were last here.*Older ones aren't on this machine/);
  assert.match(d.text, /For you:\n- carol \(to ann\): call me/);
  assert.match(d.text, /… \d+ more lines$/);
});

test('since: minutes, then hours, then days', () => {
  assert.deepEqual([0, 59_000, 90 * 60_000, 2 * HOUR, 47 * HOUR, 49 * HOUR, 9 * 24 * HOUR].map(since),
    ['1 minute', '1 minute', '90 minutes', '2 hours', '47 hours', '2 days', '9 days']);
});
