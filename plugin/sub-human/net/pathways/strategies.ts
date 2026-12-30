// How two machines connect, one strategy per kind of address an invite line names (core/address.ts; ARCHITECTURE §8):
// the joiner's dial, the address a host puts in a line, and what the host publishes for each way to invite. Which one
// applies is looked up here, by an address's kind or an invite's pathway, and asked nowhere else. The transports are the
// files beside this one; iroh's is loaded only at its first use, by the daemon's `iroh` (net/daemon/net.ts), since the
// one endpoint it opens serves the host and the links alike.
import { setTimeout as sleep } from 'node:timers/promises';
import type { Duplex } from 'node:stream';
import type { Address, AddressOf, Kind } from '../../core/address.js';
import type { Pathway } from '../../core/api.js';
import { flagsBut } from '../../core/api.js';
import { sshAddress } from '../../core/host-rules.js';
import type { Result } from '../../core/result.js';
import { err, ok } from '../../core/result.js';
import type { Forward, Published } from '../host.js';
import type { Endpoint } from './iroh.js';
import { dialSsh } from './ssh.js';
import { dialWs, expose } from './tailscale.js';

/** What a strategy uses of the daemon it runs in. */
export interface Here {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** This machine's iroh endpoint, opened at the first call; IROH_LATE when that takes longer than `waitMs`. */
  iroh(waitMs: number): Promise<Result<Endpoint>>;
}
export interface Strategy<A extends Address = Address> {
  /** The joiner's side: a byte stream to the host the line names. */
  dial(via: A, code: string, here: Here): Promise<Duplex>;
  /** The host's side: the address for a line, from the origin published for it (for ssh, how to reach this machine's sshd) and the listener's port. */
  address(origin: string, port: number): Result<A>;
  /** Added to the line that tells a joiner the dial failed. */
  readonly otherwise?: string;
}

/** A pathway that isn't ready on this machine yet, though it will be: its message says what to do, not the host. */
export class NotYet extends Error {}
/** How long a command waits on iroh's first start, inside its call's 10 s (commands/daemon.ts). */
const IROH_WAIT_MS = 8_000;
export const IROH_LATE = 'sub-human is fetching iroh (about 6 MB, once); try again in a minute';
/** How long one iroh dial looks for the host, inside a join's call; a link's engine dials again on its own backoff. */
const IROH_DIAL_MS = 8_000;
/** Of that, what a join may wait for iroh's first start; then it is told to wait, rather than outlast its call. */
const IROH_JOIN_WAIT_MS = 4_000;

/** This machine's iroh endpoint and one try at it, in time for a join's call to be answered. */
async function inTime<T>(here: Here, go: (e: Endpoint) => Promise<T>): Promise<T> {
  const until = Date.now() + IROH_DIAL_MS;
  const e = await here.iroh(IROH_JOIN_WAIT_MS);
  if (!e.ok) throw e.error === IROH_LATE ? new NotYet(e.error) : new Error(e.error);
  return Promise.race([go(e.value), sleep(until - Date.now(), null, { ref: false }).then(() => { throw new Error('iroh found no way to the host in time'); })]);
}
/** The joiner's side of a short line (net/invite.ts): a stream to the door of that key, and the card shown there. */
export const knock = (door: Buffer, here: Here): Promise<{ stream: Duplex; card: Buffer }> => inTime(here, e => e.knock(door));

const STRATEGIES: { readonly [K in Kind]: Strategy<AddressOf<K>> } = {
  https: { // Tailscale's Funnel and Serve alike
    dial: (via, code, here) => dialWs(via.origin, code, here.env),
    address: origin => ok({ kind: 'https', origin }),
  },
  ssh: {
    dial: (via, _code, here) => dialSsh(via, here.env),
    address(origin, port) {
      const a = sshAddress(origin);
      return a ? ok({ kind: 'ssh', ...a, port }) : err(`"${origin}" is not an ssh address. Set SUB_HUMAN_SSH_ADDR to [user@]host`);
    },
  },
  iroh: {
    dial: (via, _code, here) => inTime(here, e => e.dial(via.id)),
    address: id => ok({ kind: 'iroh', id }),
    otherwise: `. Ask the host for an invite made with ${flagsBut('iroh')}`, // the other pathways are the host's to choose
  },
};
/** The strategy for an address. Each takes its own kind alone, which the table's type holds it to. */
export const strategyFor = (kind: Kind): Strategy => STRATEGIES[kind];
/** The strategy each way to invite uses. */
export const INVITES: Readonly<Record<Pathway, Strategy>> = { iroh: STRATEGIES.iroh, public: STRATEGIES.https, tailnet: STRATEGIES.https, ssh: STRATEGIES.ssh };

/** What the host brings up for an invite, and keeps up while anyone may come through it; an ssh one needs only its sshd. */
export const PUBLISH: Readonly<Record<Published, (port: number, here: Here) => Promise<Result<Forward>>>> = {
  public: (port, here) => expose('public', port, here.env),
  tailnet: (port, here) => expose('tailnet', port, here.env),
  async iroh(_port, here) {
    const e = await here.iroh(IROH_WAIT_MS);
    if (!e.ok) return e.error === IROH_LATE ? e : err(`${e.error}. Type /room invite ${flagsBut('iroh')} to invite another way`);
    e.value.serve(true);
    return ok({ origin: e.value.id, off: () => { e.value.serve(false); return Promise.resolve(); }, door: (key, card) => e.value.door(key, card) });
  },
};
export const isPublished = (p: Pathway): p is Published => p in PUBLISH;
