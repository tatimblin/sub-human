// core/host-rules.ts: which machines have gone silent, and that each is said once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GONE_MS, silent } from './host-rules.js';

test('silent: a machine not heard for GONE_MS is given once, with when it was last heard, until it speaks again (R15b)', () => {
  const heard = new Map([['a', 1000], ['b', 50_000], ['left', 0]]);
  assert.deepEqual(silent(heard, ['a', 'b'], 1000 + GONE_MS - 1, GONE_MS), []);
  assert.ok(!heard.has('left'), 'one no longer let in is forgotten');
  assert.deepEqual(silent(heard, ['a', 'b'], 1000 + GONE_MS, GONE_MS), [['a', 1000]]);
  assert.deepEqual(silent(heard, ['a', 'b'], 1001 + GONE_MS, GONE_MS), [], 'said once');
  heard.set('a', 200_000);
  assert.deepEqual(silent(heard, ['a'], 200_000 + GONE_MS, GONE_MS), [['a', 200_000]]);
});

test('silent: a machine never heard has its whole time from the first look, as after a host starts (R15b)', () => {
  const heard = new Map<string, number>();
  assert.deepEqual(silent(heard, ['a'], 5000, GONE_MS), []);
  assert.deepEqual(silent(heard, ['a'], 5000 + GONE_MS, GONE_MS), [['a', 5000]]);
});
