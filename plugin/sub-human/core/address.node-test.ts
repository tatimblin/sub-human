import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../vendor/valibot.mjs';
import { addressSchema, readAddress, writeAddress } from './address.js';
import type { Address } from './address.js';
import { flagsBut } from './api.js';

const ID = 'e855b2b090c65cab3415bc0150b5c85037c7f4a8b48c0b36c9d1ec04bd23e553';

test('an address of every kind reads back from its line, and from a link file, as it was (R29, R30)', () => {
  const rows: [Address, string][] = [
    [{ kind: 'https', origin: 'https://devbox.tail1234.ts.net' }, 'https://devbox.tail1234.ts.net/vole-8126'],
    [{ kind: 'https', origin: 'https://devbox.tail1234.ts.net:8443' }, 'https://devbox.tail1234.ts.net:8443/vole-8126'],
    [{ kind: 'ssh', host: 'devbox', user: null, sshPort: null, port: 7311 }, 'ssh://devbox/vole-8126?port=7311'],
    [{ kind: 'ssh', host: 'box.example.com', user: 'jess', sshPort: 2222, port: 7311 }, 'ssh://jess@box.example.com:2222/vole-8126?port=7311'],
    [{ kind: 'iroh', id: ID }, `iroh://${ID}/vole-8126`],
  ];
  for (const [via, line] of rows) {
    assert.equal(writeAddress(via, 'vole-8126'), line);
    assert.deepEqual(readAddress(new URL(line)), { ok: true, value: via });
    assert.deepEqual(v.parse(addressSchema, JSON.parse(JSON.stringify(via))), via);
  }
});

test('a line that names no address says what is wrong with it, in one line (R30)', () => {
  const rows: [string, string][] = [
    ['ftp://devbox/vole-8126', 'that is not an invite line; copy the whole one from the host\'s message'],
    ['https://jess@devbox/vole-8126', 'an https invite has no user or query'],
    ['ssh://devbox/vole-8126', 'an ssh invite needs ?port=PORT'],
    ['ssh://devbox/vole-8126?port=0', 'an ssh invite needs ?port=PORT'],
    ['ssh://-oProxyCommand=x/vole-8126?port=7311', 'not an ssh host'],
    [`iroh://${ID.slice(1)}/vole-8126`, 'an iroh invite names a 64-digit endpoint id'],
  ];
  for (const [line, error] of rows) assert.deepEqual(readAddress(new URL(line)), { ok: false, error }, line);
});

test('the invite flags are offered in one order, without the way that just failed', () => {
  assert.equal(flagsBut(), '--iroh, --public, --tailnet or --ssh');
  assert.equal(flagsBut('iroh'), '--public, --tailnet or --ssh');
  assert.equal(flagsBut('public', 'tailnet'), '--iroh or --ssh');
  assert.equal(flagsBut('iroh', 'public', 'tailnet'), '--ssh');
});
