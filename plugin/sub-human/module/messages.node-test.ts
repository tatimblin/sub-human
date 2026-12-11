// messages.ts addressed: which `to` is a member of my room, and the lines a send draws. A throw here would let the send go native, so every input
// answers, whatever the engine hands the hook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressed, sentLine, unsentLine } from './messages.js';

test('NAME.CODE of my room is that NAME; any other address is null', () => {
  assert.equal(addressed('bob.otter-4821', 'otter-4821'), 'bob');
  assert.equal(addressed('bob-2.otter-4821', 'otter-4821'), 'bob-2');
  assert.equal(addressed('bob.heron-1111', 'otter-4821'), null);
  assert.equal(addressed('team-lead', 'otter-4821'), null);
  assert.equal(addressed('.otter-4821', 'otter-4821'), null);
});

test('a to that is no string is null, never a throw', () => {
  for (const to of [undefined, null, 42, { name: 'bob.otter-4821' }, ['bob.otter-4821']]) assert.equal(addressed(to, 'otter-4821'), null);
});

test('a carried send is one line to whose Claude, the text collapsed and cut near 100 characters (R6)', () => {
  assert.equal(sentLine('jess', 'GET /api/items is now paginated\n\treturns { items, nextCursor }'), "to jess's Claude: GET /api/items is now paginated returns { items, nextCursor }");
  assert.equal(sentLine('jess', 'rebase first', true), "to jess's Claude, held until they're back: rebase first"); // no session now (R6)
  const long = sentLine('jess', 'y'.repeat(300));
  assert.ok(long.endsWith('…'));
  assert.equal(long.length, "to jess's Claude: ".length + 100);
  assert.equal(sentLine('j[ess]', '\u001b[31mred'), "to jess's Claude: red");
});

test('a refused send is one line to whose Claude and why (R6)', () => {
  assert.equal(unsentLine('jess', 'the daemon\nsaid no'), "didn't send to jess's Claude: the daemon said no");
});
