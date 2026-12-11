// A message held for a member away, sealed to one of their machines' link keys (R6): only that machine opens it, so
// the host's disk holds it unreadable. An ephemeral X25519 key, HKDF-SHA256 over the shared secret, then
// ChaCha20-Poly1305 under a key used once: `ephemeral public key ‖ ciphertext ‖ tag`, base64url.
import crypto from 'node:crypto';
import type { KeyPair } from './channel.js';
import { dh, generateKeyPair } from './channel.js';

const INFO = Buffer.from('sub-human held message 1');
const NONCE = Buffer.alloc(12);
const key = (shared: Buffer, e: Buffer, to: Buffer): Buffer => Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.concat([e, to]), INFO, 32));

export function seal(text: string, to: Buffer): string {
  const e = generateKeyPair();
  const c = crypto.createCipheriv('chacha20-poly1305', key(dh(e.priv, to), e.pub, to), NONCE, { authTagLength: 16 });
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([e.pub, body, c.getAuthTag()]).toString('base64url');
}

/** The text sealed to `me`, or null for anything else: another machine's, or altered. */
export function open(sealed: string, me: KeyPair): string | null {
  try {
    const b = Buffer.from(sealed, 'base64url');
    const e = b.subarray(0, 32);
    const d = crypto.createDecipheriv('chacha20-poly1305', key(dh(me.priv, e), e, me.pub), NONCE, { authTagLength: 16 });
    d.setAuthTag(b.subarray(b.length - 16));
    return Buffer.concat([d.update(b.subarray(32, b.length - 16)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
