// session.ts: what a session knows of its room, and what outlives the room.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forget, fresh } from './session.js';

test('forget: whatever the room was, the session starts the next one with nothing of it, and keeps what is its own', () => {
  const s = fresh();
  const own = { touched: [{ path: 'a.ts', at: 1 }], titled: 'ann.vole-1234', said: ['ping'], drawn: 2, turns: { started: 3, ended: 2, at: 9 } };
  Object.assign(s, own, { queue: [{ at: 1, label: 'bob', text: 'x', value: 1 }], held: 1, fed: 4, mark: 7, back: 'x', shown: 'Room', away: true, hosted: true, asked: { at: 1, to: 'bob' } });
  s.plans.stored.set('auth', '/plans/auth.md');
  s.plans.skip.set('review:auth:1', 'done');
  s.plans.dismissed.set('review:auth:1', 2);
  s.plans.told.add('auth:1');
  forget(s);
  assert.deepEqual(s, { ...fresh(), ...own });
});
