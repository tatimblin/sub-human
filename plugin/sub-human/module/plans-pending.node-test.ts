// plans-pending.ts: the review pane's diff between two plan versions, and who is behind the version it shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paneLines, planDiff } from './plans-pending.js';
import { LARDER, LARDER_TEXT } from '../test/support/larder.js';


test('a changed line is a hunk of its own, with no file header', () => {
  const d = planDiff('paging', '1. store\n2. api\n', '1. store\n2. api with cursors\n');
  assert.match(d, /^@@ /);
  assert.match(d, /^-2\. api$/m);
  assert.match(d, /^\+2\. api with cursors$/m);
  assert.doesNotMatch(d, /^(?:Index|===|---|\+\+\+)/m);
});

test('the pane heads with who is behind the version, its parts with each owner not asked marked, and who was asked (R21, #37)', () => {
  assert.deepEqual(paneLines(LARDER, null, LARDER_TEXT).slice(0, 4), [
    'Plan larder v4 by ada, dev, with changes asked by eli', // v4 from the room, never the "(v3)" of its heading
    'Parts: dev (The store); ivy (the docs), not asked to agree; cal (the API)',
    'Asked to agree: cal, eli',
    '',
  ]);
  // a plan with no parts and nobody asked: one line
  assert.deepEqual(paneLines({ ...LARDER, kind: 'sent', credit: { wrote: ['dev'], changes: [], asked: [] } }, null, '# Larder').slice(0, 2), ['Plan larder v4 by dev', '']);
});
