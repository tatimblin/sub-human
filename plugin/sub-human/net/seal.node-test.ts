import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair } from './channel.js';
import { open, seal } from './seal.js';

test('a held message opens only on the machine it was sealed to, and not once altered (R6)', () => {
  const bob = generateKeyPair(), carol = generateKeyPair();
  const text = 'the refunds table is migrated ✓';
  const sealed = seal(text, bob.pub);
  assert.ok(!sealed.includes('refunds'));
  assert.notEqual(seal(text, bob.pub), sealed, 'a new key each time');
  assert.equal(open(sealed, bob), text);
  assert.equal(open(sealed, carol), null);
  const b = Buffer.from(sealed, 'base64url');
  b[40] = (b[40] ?? 0) ^ 1;
  assert.equal(open(b.toString('base64url'), bob), null);
  assert.equal(open('', bob), null);
});
