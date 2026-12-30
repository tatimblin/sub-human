// The iroh pathway (R29d): no Tailscale, no ssh and no account on either side. Each machine is one iroh endpoint whose
// id comes from its machine key, so a restart keeps it; a joiner dials the host by that id alone, iroh's discovery
// finds where the host is now, and its makers' public relays carry the bytes when no direct path opens (over HTTPS, so
// a network that drops UDP still works). A link is one QUIC connection with one stream carrying Noise's frames as they
// are, as `ssh -W` does. The native binding (12 to 19 MB) is not vendored: the first iroh invite or join fetches its
// platform's package from the npm registry into the home, and each load checks it against the hashes pinned here.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Duplex } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import type * as Binding from '@number0/iroh';
import type { Result } from '../../core/result.js';
import { err, ok } from '../../core/result.js';
import { perNet } from '../../core/host-rules.js';
import { HANDSHAKE_MS } from '../channel.js';
import type { KeyPair } from '../channel.js';
import { CARD_BYTES } from '../invite.js';

type Iroh = typeof Binding;
/** The binding's version, as the repo's package.json pins it for its types. */
export const VERSION = '2.0.0';
/** Each platform package's tarball (npm's integrity) and the binding in it (sha256, checked at every load). */
const PINS: Readonly<Record<string, { readonly tgz: string; readonly node: string }>> = {
  'darwin-arm64': { tgz: 'sha512-eZcNuYuZutJgeRXCS+oSqpSv76xX6cABldooxsjMQX+hrS6PSwYsuE5Nr/fHA+FZaDZK+KGSMe2l8HVYbY1nkQ==', node: '17c428f63442a501945f481e54f756f5d3cae588f524f612738897b6ded58dd0' },
  'darwin-x64': { tgz: 'sha512-+PJFyN3FafAR2gzBiHoQwppXO29uepSCeLSO0aBoVYJc2rDm/UciUhpQP6fB+dGs9zpzYRSLUDMcVijPUJwTdw==', node: 'e8dc50ef209bbf45cab3c0a8e48284a3e84bd67dd0bf960aec86ccd4783076b9' },
  'linux-x64-gnu': { tgz: 'sha512-N30Xdk9NDQ7enYgyK+cax3Ewe25hhRYK7FTubygIp/dTcqKUnIQVAdU4M7HBl9uERhGqaZg8qp9k6RvoKAqs1w==', node: 'c34d587fd6653b03171ddde2ac9e7eb1cf6c38ddce53ac7c6f81df1df8667f56' },
  'linux-arm64-gnu': { tgz: 'sha512-WIQjH59pbxBXgtM6ioD8wd6LrR5Z2UF9lm08j7nrOCddhlhK5ds1AXd/BjdisxVBnycLaK3i7rPbg3kF2+SSRg==', node: 'ef2e1326561a5c5cc2c9130f0e52b42180159eba7d4c0daeb3f78291353f8140' },
  'linux-x64-musl': { tgz: 'sha512-+Qf9a9rFuz0zdPk0LJlrSrqIYkX8Oic5kBgjniQ1ivbgKG2CL4NPI7Ai5K2jaDClNWqr8i6LNcfXJNsUSIAAJw==', node: '33368b83c2fe9634ef1266c894b2d54445b8efdeca201f2eebbd7c137cd1a771' },
  'linux-arm64-musl': { tgz: 'sha512-wm9aJ9X00xbrP7SO822vgHfC+ERxwefUCOX0rWK7vQ0iU2FzGWSLYtkfLHwSxSs8rfwz0iEuG7NjbxKxS7dxXQ==', node: '3ed27bbf8ab5a3a42aa0f29bec0adc0045431533aba50c516221e96d7a6c51ad' },
};
const ALPN = Buffer.from('sub-human/1');
const FETCH_MS = 60_000;
const READ_MAX = 64 * 1024;
/** Connections that have not sent a byte yet: the host's own caps count one only from its first (net/host.ts). */
const OPENING_MAX = 32;
type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/** This machine as iroh's packages name it (glibc or musl on Linux), or null where none is built. */
export function platform(os: string = process.platform, arch: string = process.arch, glibc: boolean = hasGlibc()): string | null {
  const p = os === 'linux' ? `linux-${arch}-${glibc ? 'gnu' : 'musl'}` : `${os}-${arch}`;
  return p in PINS ? p : null;
}
function hasGlibc(): boolean {
  const header: unknown = Reflect.get(process.report.getReport(), 'header');
  return typeof header === 'object' && header !== null && typeof Reflect.get(header, 'glibcVersionRuntime') === 'string';
}
export const binaryFile = (home: string, p: string): string => path.join(home, 'iroh', VERSION, `iroh.${p}.node`);
/** Whether the first iroh use has fetched the binary into this home. */
export const fetched = async (home: string): Promise<boolean> => {
  const p = platform();
  return p !== null && await fs.access(binaryFile(home, p)).then(() => true, () => false);
};
const sha = (alg: string, b: Buffer, enc: 'hex' | 'base64'): string => crypto.createHash(alg).update(b).digest(enc);

/** The binding, fetched into the home on its first use; a failure is tried afresh next time. */
let loading: Promise<Result<Iroh>> | null = null;
export function binding(home: string, get: Fetch = fetch): Promise<Result<Iroh>> {
  loading ??= load(home, get).catch((e: unknown): Result<Iroh> => err(`iroh could not be kept in ${home} (${asError(e).message})`)).then(r => { if (!r.ok) loading = null; return r; });
  return loading;
}
async function load(home: string, get: Fetch): Promise<Result<Iroh>> {
  const p = platform(), pin = p === null ? undefined : PINS[p];
  if (p === null || !pin) return err(`iroh has no build for ${process.platform} ${process.arch}`);
  const file = binaryFile(home, p);
  let bytes: Buffer | null = await fs.readFile(file).catch(() => null);
  if (!bytes) {
    const got = await fetchBinary(p, pin.tgz, get);
    if (!got.ok) return got;
    bytes = got.value;
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(tmp, bytes, { mode: 0o600 });
    await fs.rename(tmp, file);
  }
  if (sha('sha256', bytes, 'hex') !== pin.node) return err(`${file} is not the iroh sub-human pins; delete it and try again`);
  try {
    const mod: unknown = createRequire(import.meta.url)(file);
    return isBinding(mod) ? ok(mod) : err('iroh loaded without its endpoint');
  } catch (e) { return err(`iroh did not load (${e instanceof Error ? e.message : String(e)})`); }
}
const isBinding = (m: unknown): m is Iroh => typeof m === 'object' && m !== null && typeof Reflect.get(m, 'Endpoint') === 'function';

async function fetchBinary(p: string, integrity: string, get: Fetch): Promise<Result<Buffer>> {
  const url = `https://registry.npmjs.org/@number0/iroh-${p}/-/iroh-${p}-${VERSION}.tgz`;
  let tgz: Buffer;
  try {
    const r = await get(url, { signal: AbortSignal.timeout(FETCH_MS) });
    if (!r.ok) return err(`npm answered ${r.status} for iroh`);
    tgz = Buffer.from(await r.arrayBuffer());
  } catch (e) { return err(`iroh could not be fetched from npm (${e instanceof Error ? e.message : String(e)})`); }
  if (`sha512-${sha('sha512', tgz, 'base64')}` !== integrity) return err('the iroh package npm sent is not the one sub-human pins');
  const node = untar(gunzipSync(tgz), `package/iroh.${p}.node`);
  return node ? ok(node) : err('the iroh package holds no binary');
}

/** One file out of a tar: 512-byte headers, each followed by its file's blocks. */
export function untar(tar: Buffer, name: string): Buffer | null {
  for (let at = 0; at + 512 <= tar.length;) {
    const field = (from: number, to: number): string => tar.toString('latin1', at + from, at + to).replace(/\0[^]*$/, '').trim();
    const n = field(0, 100), size = parseInt(field(124, 136) || '0', 8);
    if (!n || !Number.isFinite(size)) return null;
    if (n === name) return Buffer.from(tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return null;
}

/** One stream of a connection as a socket-like Duplex: reads one at a time (so pause stops reading), closed once ended. */
function streamOf(conn: Binding.Connection, bi: Binding.BiStream): Duplex {
  const d = new Duplex({
    read() { bi.recv.read(READ_MAX).then(b => { d.push(b.length ? Buffer.from(b) : null); }, (e: unknown) => { d.destroy(asError(e)); }); },
    write(chunk: Buffer, _enc, cb) { bi.send.writeAll(chunk).then(() => { cb(); }, (e: unknown) => { cb(asError(e)); }); },
    final(cb) { bi.send.finish().then(() => { cb(); }, (e: unknown) => { cb(asError(e)); }); },
    destroy(e, cb) { try { conn.close(0n, Buffer.alloc(0)); } catch { /* already closed */ } cb(e); },
  });
  d.once('end', () => { d.destroy(); });
  void conn.closed().then(() => { d.destroy(); }, () => { d.destroy(); });
  return d;
}
const asError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

export interface Endpoint {
  /** This machine's endpoint id, which a joined room's link dials. */
  readonly id: string;
  /** A byte stream to the endpoint `id`, wherever it is now. */
  dial(id: string): Promise<Duplex>;
  /** Takes connections, handing each to the accept it was opened with, or refuses them. */
  serve(on: boolean): void;
  /** Answers one short line's door (net/invite.ts): another endpoint, of the line's own key, that shows `card` to whoever knocks. */
  door(key: Buffer, card: Buffer): Promise<Result<Door>>;
  /** A byte stream to the door of that key, and the card shown there. */
  knock(key: Buffer): Promise<{ stream: Duplex; card: Buffer }>;
  close(): Promise<void>;
}
export interface Door { close(): Promise<void> }
/** Sent first at a door: iroh tells the host of a stream only once the joiner has sent something. */
const KNOCK = Buffer.of(1);

/** This machine's endpoint, its key derived from the machine key; it refuses connections until serve(true). */
export async function open(home: string, key: KeyPair, accept: (stream: Duplex, source: string) => void, get?: Fetch): Promise<Result<Endpoint>> {
  const b = await binding(home, get);
  if (!b.ok) return b;
  const I = b.value;
  let serving = false, opening = 0;
  const doors = new Set<Door>();
  /** An endpoint of `secretKey`, each stream it takes handed to `to` with its source while `on()`. */
  const bind = async (secretKey: Buffer, alpns: Buffer[], on: () => boolean, to: (stream: Duplex, source: string) => void | Promise<void>): Promise<Binding.Endpoint> => {
    const ep = await I.Endpoint.bind({ secretKey, alpns });
    const take = async (inc: Binding.Incoming): Promise<void> => {
      if (opening++ >= OPENING_MAX || !on()) { await inc.refuse(); return; }
      const from = await inc.remoteAddr();
      const conn = await (await inc.accept()).connect();
      // the stream opens with the dial's first bytes; one that never sends any holds nothing
      const t = setTimeout(() => { conn.close(0n, Buffer.alloc(0)); }, HANDSHAKE_MS);
      const bi = await conn.acceptBi().finally(() => { clearTimeout(t); });
      // a direct dial is capped by its address, as Funnel's are; a relayed one by its endpoint id, which costs nothing
      // to change, so the host's total cap is what holds
      await to(streamOf(conn, bi), from.kind === 'ip' && from.addr ? perNet(from.addr.replace(/^\[?(.*?)\]?:\d+$/, '$1')) : `iroh:${conn.remoteId().toString()}`);
    };
    void (async () => {
      for (let inc = await ep.acceptNext().catch(() => null); inc; inc = await ep.acceptNext().catch(() => null)) void take(inc).catch(() => undefined).finally(() => { opening--; });
    })();
    return ep;
  };
  const down = (e: unknown): Result<never> => err(`iroh did not start (${asError(e).message})`);
  let ep: Binding.Endpoint;
  try { ep = await bind(crypto.createHash('sha256').update('sub-human iroh key v1\0').update(key.priv).digest(), [], () => serving, accept); } catch (e) { return down(e); }
  const dial = async (id: string): Promise<Duplex> => {
    const conn = await ep.connect(new I.EndpointAddr(I.EndpointId.fromString(id)), ALPN).catch((e: unknown) => { throw new Error(`iroh found no way to ${id.slice(0, 10)} (${asError(e).message})`); });
    return streamOf(conn, await conn.openBi());
  };
  return ok({
    id: ep.id().toString(),
    dial,
    serve(on) { serving = on; ep.setAlpns(on ? [ALPN] : []); },
    async door(k, card) {
      let at: Binding.Endpoint;
      try { at = await bind(k, [ALPN], () => true, async (stream, source) => { await answer(stream, card); accept(stream, source); }); } catch (e) { return down(e); }
      const d: Door = { close: () => { doors.delete(d); return at.close(); } };
      doors.add(d);
      return ok(d);
    },
    async knock(k) {
      const stream = await dial(I.SecretKey.fromBytes(k).public().toString());
      return { stream, card: await ask(stream) };
    },
    async close() { await Promise.all([...[...doors].map(d => d.close()), ep.close()]); },
  });
}

/** The joiner's side of a knock: the card it is shown. What goes wrong later it reads off the stream (net/link.ts). */
export function ask(stream: Duplex): Promise<Buffer> {
  stream.on('error', () => undefined);
  stream.write(KNOCK);
  return bytes(stream, CARD_BYTES);
}
/** The host's side of a knock: the card shown, and the stream left where the handshake starts. */
export async function answer(stream: Duplex, card: Buffer): Promise<void> {
  stream.on('error', () => undefined);
  await bytes(stream, KNOCK.length);
  stream.write(card);
}
/** The next `n` bytes of a stream nobody reads yet, what follows them left in it; a stream that ends or stalls first is closed. */
function bytes(stream: Duplex, n: number): Promise<Buffer> {
  return new Promise((res, rej) => {
    const done = (): void => { clearTimeout(t); stream.off('readable', look).off('close', over); };
    const over = (): void => { done(); stream.destroy(); rej(new Error('it closed before it answered')); };
    const look = (): void => {
      const got: unknown = stream.read(n);
      if (Buffer.isBuffer(got) && got.length === n) { done(); res(got); } else if (got !== null || stream.readableEnded) over();
    };
    const t = setTimeout(over, HANDSHAKE_MS);
    stream.on('readable', look).on('close', over);
  });
}
