// What an invite line names: the address a joiner reaches the host by, one kind per way of connecting, with its text in
// a line and back and its shape in a joined room's link file. What each kind does is net/pathways/strategies.ts. Shapes:
//   https://NODE.TAILNET.ts.net/CODE                Tailscale's Funnel (public) or Serve (tailnet): the same shape
//   ssh://[USER@]HOST[:SSHPORT]/CODE?port=PORT      ssh -W 127.0.0.1:PORT HOST, through the joiner's own account
//   iroh://ENDPOINTID/CODE                          the host's iroh endpoint, by its id (64 hex digits)
import * as v from '../vendor/valibot.mjs';
import { either } from './api.js';
import { parsePort } from './host-rules.js';
import type { Result } from './result.js';
import { err, ok } from './result.js';

export type Address =
  | { kind: 'https'; origin: string }
  | { kind: 'ssh'; host: string; user: string | null; sshPort: number | null; port: number }
  | { kind: 'iroh'; id: string };
export type Kind = Address['kind'];
export type AddressOf<K extends Kind> = Extract<Address, { kind: K }>;
const SHAPES = {
  https: v.object({ kind: v.literal('https'), origin: v.string() }),
  ssh: v.object({ kind: v.literal('ssh'), host: v.string(), user: v.nullable(v.string()), sshPort: v.nullable(v.number()), port: v.number() }),
  iroh: v.object({ kind: v.literal('iroh'), id: v.string() }),
} satisfies { [K in Kind]: v.GenericSchema<AddressOf<K>> };
export const addressSchema: v.GenericSchema<Address> = v.variant('kind', Object.values(SHAPES));

const HOST = /^[A-Za-z0-9][A-Za-z0-9.-]*$/; // never an ssh option: no leading '-'
const USER = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const ENDPOINT = /^[0-9a-f]{64}$/;
const port = (s: string | null): number | null => (s === null ? null : parsePort(s) || null); // 0 names no port
const unescape = (s: string): string | null => { try { return decodeURIComponent(s); } catch { return null; } };

interface Text<A extends Address = Address> { write(via: A, code: string): string; read(url: URL): Result<A> }
/** Each kind's text, by its scheme. */
const TEXT: { readonly [K in Kind]: Text<AddressOf<K>> } = {
  https: {
    write: (via, code) => `${via.origin}/${code}`,
    read: url => (url.username || url.password || url.search ? err('an https invite has no user or query') : ok({ kind: 'https', origin: url.origin })),
  },
  ssh: {
    write: (via, code) => `ssh://${via.user ? `${via.user}@` : ''}${via.host}${via.sshPort ? `:${via.sshPort}` : ''}/${code}?port=${via.port}`,
    read(url) {
      const listener = port(url.searchParams.get('port'));
      const sshPort = url.port ? port(url.port) : null;
      const user = url.username ? unescape(url.username) ?? '' : null;
      if (listener === null || (url.port && sshPort === null)) return err('an ssh invite needs ?port=PORT');
      if (!HOST.test(url.hostname) || (user !== null && !USER.test(user)) || url.password) return err('not an ssh host');
      return ok({ kind: 'ssh', host: url.hostname, user, sshPort, port: listener });
    },
  },
  iroh: {
    write: (via, code) => `iroh://${via.id}/${code}`,
    read: url => (!ENDPOINT.test(url.host) || url.username || url.password || url.search ? err('an iroh invite names a 64-digit endpoint id') : ok({ kind: 'iroh', id: url.host })),
  },
};

/** An invite line up to its `#`. */
export function writeAddress(via: Address, code: string): string {
  const text: Text = TEXT[via.kind];
  return text.write(via, code);
}
/** The address a line names; its path and fragment are the line's own (net/invite.ts). */
export function readAddress(url: URL): Result<Address> {
  const text = Object.entries(TEXT).find(([kind]) => url.protocol === `${kind}:`)?.[1];
  return text ? text.read(url) : err(`an invite line starts with ${either(Object.keys(TEXT).map(kind => `${kind}://`))}`);
}
