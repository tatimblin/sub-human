/**
 * net/invite.ts: invite lines (R30). A line is ADDRESS#WORD: the address names its pathway, the host and the room code
 * (core/address.ts, with each kind's shape), and the word is the host's X25519 key (32 bytes) then a 128-bit single-use
 * secret, in lower-case Crockford base32 (77 characters, nothing a chat app eats or turns into markup).
 *
 * The secret never goes on the wire. Message 3 of the handshake carries mac(): an HMAC keyed by it over both keys, so it
 * binds the joiner's link key and is useless to anyone who only sees it. The host keeps a record per line holding the
 * MAC key, not the secret, and verify() checks a payload against them in constant time before any other work.
 */
import crypto from 'node:crypto';
import type { Result } from '../core/result.js';
import { err, ok } from '../core/result.js';
import { CODE } from '../core/api.js';
import type { Address } from '../core/address.js';
import { readAddress, writeAddress } from '../core/address.js';

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const LOOKALIKE: Readonly<Record<string, string>> = { i: '1', l: '1', o: '0' };
const KEY_BYTES = 32, SECRET_BYTES = 16, BYTES = KEY_BYTES + SECRET_BYTES;
const WORD_LEN = Math.ceil((BYTES * 8) / 5);
const WORD = new RegExp(`^[${ALPHABET}]{${WORD_LEN}}$`);
export interface Invite { code: string; hostKey: Buffer; secret: Buffer; via: Address }

/** open → pending (dialled, waiting on the host's answer) → used, or open again when nobody answered; refused or taken back is dead. */
export type InviteState = 'open' | 'pending' | 'used' | 'dead';

/** The host's record of a line. It holds the MAC key, never the secret, so it cannot rebuild the line. */
export interface InviteRecord {
  id: string;
  code: string;
  name: string;
  macKey: string;
  expiresAt: number;
  state: InviteState;
}

export type Verdict =
  | { kind: 'open'; record: InviteRecord }
  /** a pending or used line dialled again: the host refuses both dials and alerts */
  | { kind: 'again'; record: InviteRecord }
  | { kind: 'dead'; record: InviteRecord }
  /** never used in its time: the joiner is told so */
  | { kind: 'expired'; record: InviteRecord }
  | { kind: 'none' };

function encodeWord(bytes: Buffer): string {
  let n = BigInt(`0x${bytes.toString('hex')}`), out = '';
  for (let i = 0; i < WORD_LEN; i++) { out = (ALPHABET[Number(n & 31n)] ?? '') + out; n >>= 5n; }
  return out;
}

function decodeWord(text: string): Buffer | null {
  const w = text.toLowerCase().replace(/[ilo]/g, c => LOOKALIKE[c] ?? c);
  if (!WORD.test(w)) return null;
  let n = 0n;
  for (const c of w) n = (n << 5n) | BigInt(ALPHABET.indexOf(c));
  if (n >> BigInt(BYTES * 8)) return null; // more bits than a word holds
  return Buffer.from(n.toString(16).padStart(BYTES * 2, '0'), 'hex');
}

const macKeyOf = (secret: Buffer): Buffer => crypto.createHash('sha256').update('sub-human invite key v2\0').update(secret).digest();
const macWith = (macKey: Buffer, hostKey: Buffer, joinerKey: Buffer): Buffer =>
  crypto.createHmac('sha256', macKey).update('sub-human invite mac v2\0').update(hostKey).update(joinerKey).digest();

/** Message 3's payload for this line and the joiner's link key. */
export const mac = (invite: Invite, joinerKey: Buffer): Buffer => macWith(macKeyOf(invite.secret), invite.hostKey, joinerKey);

export const format = (invite: Invite): string => `${writeAddress(invite.via, invite.code)}#${encodeWord(Buffer.concat([invite.hostKey, invite.secret]))}`;

/** A new line bound to the expected name and this host's key, and the host's record of it. */
export function mint(o: { code: string; name: string; hostKey: Buffer; via: Address; now: number; ttlMs: number }): {
  line: string;
  record: InviteRecord;
} {
  const secret = crypto.randomBytes(SECRET_BYTES);
  if (o.hostKey.length !== KEY_BYTES) throw new TypeError('an invite needs a 32-byte host key');
  const invite: Invite = { code: o.code, hostKey: o.hostKey, secret, via: o.via };
  const line = format(invite);
  const parsed = parse(line);
  if (!parsed.ok) throw new TypeError(`cannot mint an invite: ${parsed.error}`);
  const macKey = macKeyOf(secret);
  const id = crypto.createHash('sha256').update(macKey).digest('hex').slice(0, 12);
  return { line, record: { id, code: o.code, name: o.name, macKey: macKey.toString('base64url'), expiresAt: o.now + o.ttlMs, state: 'open' } };
}

export function parse(text: string): Result<Invite> {
  let url: URL;
  try { url = new URL(text.trim()); } catch { return err('not an invite line'); }
  const via = readAddress(url);
  if (!via.ok) return via;
  const code = url.pathname.slice(1);
  if (!CODE.test(code)) return err('the line names no room');
  const bytes = decodeWord(url.hash.slice(1));
  if (!bytes) return err('the line is cut short or mistyped');
  return ok({ code, hostKey: bytes.subarray(0, KEY_BYTES), secret: bytes.subarray(KEY_BYTES), via: via.value });
}

/** Which record, if any, message 3's payload was made for. Every record is checked, in constant time each. */
export function verify(payload: Buffer, hostKey: Buffer, joinerKey: Buffer, records: readonly InviteRecord[], now: number): Verdict {
  let hit: InviteRecord | null = null;
  for (const r of records) {
    const want = macWith(Buffer.from(r.macKey, 'base64url'), hostKey, joinerKey);
    if (payload.length === want.length && crypto.timingSafeEqual(payload, want) && !hit) hit = r;
  }
  if (!hit) return { kind: 'none' };
  if (hit.state === 'pending' || hit.state === 'used') return { kind: 'again', record: hit };
  if (hit.state === 'dead') return { kind: 'dead', record: hit };
  if (now >= hit.expiresAt) return { kind: 'expired', record: hit };
  return { kind: 'open', record: hit };
}
