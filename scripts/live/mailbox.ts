/**
 * mailbox: how the two halves of a run pass short marks to each other. In one process it's a Map; between two
 * computers, the host's half serves that Map over HTTP on the one address it is given (its Tailscale address), under a
 * random key, for as long as the round lasts. It is a tool for tests on your own computers: no room, prompt or message
 * of sub-human's goes through it, and what comes out of it is checked data, never something to run.
 */
import http from 'node:http';
import net from 'node:net';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const NAME = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const KEY = /^[A-Za-z0-9_-]{8,64}$/;
const MAX = 256 * 1024;

export interface Mailbox { put(name: string, text: string): Promise<void>, get(name: string): Promise<string | null> }

/** A mailbox within this process. */
export function memory(held: Map<string, string> = new Map<string, string>()): Mailbox {
  return {
    put: (name, text) => { held.set(name, text); return Promise.resolve(); },
    get: name => Promise.resolve(held.get(name) ?? null),
  };
}

const PRIVATE = new net.BlockList();
for (const [a, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10]] as const) PRIVATE.addSubnet(a, bits, 'ipv4');
PRIVATE.addAddress('::1', 'ipv6');
PRIVATE.addSubnet('fc00::', 7, 'ipv6');

/** ADDR or ADDR:PORT ([ADDR]:PORT for IPv6), an address only your own computers reach; port 0 lets the system pick. */
export function parseListen(s: string): { host: string, port: number } | { error: string } {
  const m = net.isIPv6(s) ? [s, s] : /^\[?([0-9a-f.:]+?)\]?(?::(\d{1,5}))?$/i.exec(s);
  const host = m?.[1] ?? '', port = Number(m?.[2] ?? 0);
  const family = net.isIP(host);
  if (!family || port > 65535) return { error: `--listen takes this computer's own address, as ADDRESS or ADDRESS:PORT, not ${s}` };
  if (!PRIVATE.check(host, family === 6 ? 'ipv6' : 'ipv4')) return { error: `--listen takes a private address (your Tailscale one: tailscale ip -4), not ${host}` };
  return { host, port };
}

/** The port a listening server got. */
export const portOf = (s: http.Server): number => { const a = s.address(); return a && typeof a === 'object' ? a.port : 0; };

export interface Served { box: Mailbox, url: string, close(): void }

export async function serve(at: { host: string, port: number }, key: string = randomBytes(12).toString('base64url')): Promise<Served | { error: string }> {
  if (!KEY.test(key)) return { error: '--key takes 8 to 64 letters, digits, - or _' };
  const held = new Map<string, string>();
  const known = (k: string): boolean => k.length === key.length && timingSafeEqual(Buffer.from(k), Buffer.from(key));
  const server = http.createServer((req, res) => {
    const end = (code: number, body = ''): void => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(body); };
    const [, k = '', name = '', ...rest] = (req.url ?? '').split('/');
    if (!/^[\w-]+$/.test(k) || !known(k) || !NAME.test(name) || rest.length) { end(404); return; }
    if (req.method === 'GET') { const text = held.get(name); end(text === undefined ? 404 : 200, text); return; }
    if (req.method !== 'PUT') { end(405); return; }
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (d: Buffer) => { size += d.length; if (size <= MAX) parts.push(d); });
    req.on('end', () => { if (size > MAX) { end(413); return; } held.set(name, Buffer.concat(parts).toString('utf8')); end(204); });
  });
  const failed = await new Promise<Error | null>(done => { server.once('error', done); server.listen(at.port, at.host, () => { done(null); }); });
  if (failed) return { error: `can't listen on ${at.host}:${at.port}: ${failed.message}` };
  const port = portOf(server);
  const host = net.isIPv6(at.host) ? `[${at.host}]` : at.host;
  return { box: memory(held), url: `http://${host}:${port}/${key}`, close: () => { server.close(); server.closeAllConnections(); } };
}

/** The other computer's end. A request that fails is tried again by whoever waits; only a put insists. */
export function dial(url: string): Mailbox | { error: string } {
  const u = URL.canParse(url) ? new URL(url) : null;
  if (u?.protocol !== 'http:' || !KEY.test(u.pathname.slice(1))) return { error: 'the mailbox address looks like http://ADDRESS:PORT/KEY, as the host\'s computer printed it' };
  const at = (name: string): string => `${u.origin}${u.pathname}/${name}`;
  return {
    get: async name => {
      const r = await fetch(at(name), { signal: AbortSignal.timeout(10_000) }).catch(() => null);
      return r?.status === 200 ? r.text() : null;
    },
    put: async (name, text) => {
      for (let n = 0; ; n++) {
        const r = await fetch(at(name), { method: 'PUT', body: text, signal: AbortSignal.timeout(10_000) }).catch(() => null);
        if (r?.ok) return;
        if (n >= 5) throw new Error(`the host's mailbox didn't take ${name}${r ? ` (${r.status})` : ''}`);
        await new Promise(done => { setTimeout(done, 1000 * (n + 1)); });
      }
    },
  };
}
