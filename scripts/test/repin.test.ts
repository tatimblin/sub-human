// scripts/repin.ts: the one line it changes in contract.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONTRACT, setProbed } from '../repin.ts';

test('setProbed: only the probed line changes; a bad version or a missing line is an error', () => {
  const text = fs.readFileSync(CONTRACT, 'utf8');
  const r = setProbed(text, '2.1.999');
  assert.ok('text' in r);
  const before = text.split('\n'), after = r.text.split('\n');
  assert.equal(after.length, before.length);
  assert.deepEqual(after.filter((l, i) => l !== before[i]), [' "probed": "2.1.999",']);
  assert.ok('error' in setProbed(text, 'latest'));
  assert.ok('error' in setProbed('{}', '2.1.999'));
});
