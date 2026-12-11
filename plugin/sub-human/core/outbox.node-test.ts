import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Request } from './api.js';
import type { Kept, Keepable } from './outbox.js';
import { RETRY_MAX_MS, RETRY_MS, endedLine, keepable, retryIn, what } from './outbox.js';

const k = (req: Keepable): Kept => ({ id: 'x', at: 0, req });
const claim: Keepable = { op: 'task', code: 'c', from: 'bob', act: 'claim', n: 3 };
const finding: Keepable = { op: 'append', code: 'c', draft: { kind: 'finding', id: 'f', from: 'bob', by: 'claude', text: 't' } };
const work: Keepable = { op: 'append', code: 'c', draft: { kind: 'activity', id: 'a', from: 'bob', by: 'system', event: 'test', text: 'npm test', ok: true } };

test('kept: appends, task acts, plan answers and acceptances, messages; not an edit, ask or send, whose version comes next (R32)', () => {
  const reqs: Request[] = [
    finding, claim,
    { op: 'plan', code: 'c', from: 'bob', act: 'answer', name: 'p', version: 1, answer: 'agree' },
    { op: 'plan', code: 'c', from: 'bob', act: 'accept', name: 'p', version: 1, answer: 'accept' },
    { op: 'plan', code: 'c', from: 'bob', act: 'edit', name: 'p', base: 0, text: 'x' },
    { op: 'plan', code: 'c', from: 'bob', act: 'ask', name: 'p', version: 1, people: ['ann'], by: 'person' },
    { op: 'message', code: 'c', to: 'ann', from: 'bob', text: 'hi' },
  ];
  assert.deepEqual(reqs.map(r => keepable(r)), [true, true, true, true, false, false, true], 'a message waits too (R6)');
});

test('tries back off from RETRY_MS, doubling, jittered down to half, never past RETRY_MAX_MS', () => {
  assert.deepEqual([0, 1, 2].map(t => retryIn(t, 0.999_999)), [RETRY_MS, 2 * RETRY_MS, 4 * RETRY_MS]);
  assert.equal(retryIn(0, 0), RETRY_MS / 2);
  assert.equal(retryIn(1000, 0.999_999), RETRY_MAX_MS);
});

test('one line for writes that ended without landing: the one, or a count and the first; a record of work alone says nothing', () => {
  assert.deepEqual((['done', 'release'] as const).map(act => what({ op: 'task', code: 'c', from: 'bob', act, n: 2 })), ['your marking task #2 done', 'your release of task #2']);
  assert.equal(endedLine([{ kept: k(claim), why: 'task #3 is ann\'s' }], 'vole-8126'), 'your claim on task #3 in vole-8126 wasn\'t kept: task #3 is ann\'s');
  assert.equal(endedLine([{ kept: k(finding), why: 'gone' }, { kept: k(work), why: 'gone' }, { kept: k(claim), why: 'taken' }], 'c'),
    '2 things you did in c while its host was away weren\'t kept; the first, your finding in c wasn\'t kept: gone');
  assert.equal(endedLine([{ kept: k(work), why: 'gone' }], 'c'), null);
  assert.equal(endedLine([], 'c'), null);
});
