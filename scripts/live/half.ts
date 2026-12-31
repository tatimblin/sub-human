/**
 * half: one side of one run, from an empty terminal to its facts: start the session, open the room or join it, play the
 * scenario's half, wait until it's quiet, leave. The two halves pass marks through a mailbox, so the same code plays
 * both on one computer (one sub-human home, `/room demo`) and one on each of two (`/room invite`, `/room join LINE`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseJson } from '../lib/io.ts';
import type { Mailbox } from './mailbox.ts';
import { NAMES } from './scenario.ts';
import type { Scenario, Side, Stage } from './scenario.ts';
import { Failed, SHORT, Void, openSession, remove, sleep, stopDaemon, undo } from './session.ts';
import type { Session } from './session.ts';
import { field, noTokens, parseFacts, text } from './transcript.ts';
import type { Facts } from './transcript.ts';

export interface Half {
  side: Side; run: number; scenario: Scenario; box: Mailbox;
  bin: string; plugin: string; mode: string;
  /** This side's sub-human home; on one computer both sides' own. */
  home: string;
  /** The two sides are on two computers: join by an invite, connected this way. */
  apart: boolean; via: string;
  /** How long a scenario's wait lasts, in ms. */
  watch: number;
  model?: string;
  /** Where the session's record is kept. */
  keep: string | null;
  guard(): void;
  /** The session's cost, read while it runs. */
  meter(usd: () => number | null): void;
}
export interface Ended { facts: Facts, usd: number | null, stopped: { kind: 'void' | 'failed', why: string } | null }

const SETUP = 90_000;
/** A session is quiet once its record hasn't grown for this long and Claude's last turn ended. */
export const QUIET = 8_000;
export const noFacts = (): Facts => ({ lines: [], turns: [], errors: [], tokens: noTokens() });
export const other = (s: Side): Side => (s === 'host' ? 'guest' : 'host');

const CODE = /\b[a-z]+-\d{4}\b/;
/** An invite over iroh, since 1.2.0: the room's code, then 26 letters and digits. */
export const SHORT_INVITE = String.raw`[a-z]+-\d{4}-[0-9a-z]{26}`;
/** The invite line in a plugin line, `/room join LINE`; only what an invite is made of, so it can be typed as it is. */
export const inviteIn = (s: string): string | null => new RegExp(`^(?:/room join )?(${SHORT_INVITE}|(?:iroh|https|ssh)://[\\w.:/@?=&%~+-]{1,1500}#[\\w-]{1,500})$`).exec(s.trim())?.[1] ?? null;
/** The check strings (xxxx-xxxx) in a text, a room's code aside: `vole-8126` has their shape. */
export const checksIn = (s: string, code: string): string[] => (s.match(/\b[0-9a-z]{4}-[0-9a-z]{4}\b/g) ?? []).filter(c => c !== code);
/** The Let in card on a screen, from its question to its choices, with Let in the choice picked. */
export const cardIn = (screen: string): string | null => {
  const lines = screen.split('\n');
  const at = lines.findIndex(l => /❯\s*(?:1\.\s*)?Let in\b/.test(l));
  return at < 0 ? null : lines.slice(Math.max(0, at - 6), at).join('\n');
};

/** Waits for the other side's marks and puts this side's; a side that stopped tells the other, which stops too. */
export function marks(box: Mailbox, run: number, side: Side, guard: () => void): { tell(m: string, t?: string): Promise<void>, hear(m: string, ms: number): Promise<string> } {
  const name = (s: Side, m: string): string => `r${run}.${s}.${m}`;
  return {
    tell: (m, t = '1') => box.put(name(side, m), t),
    hear: async (m, ms) => {
      for (const until = Date.now() + ms; ;) {
        const got = await box.get(name(other(side), m));
        if (got !== null) return got;
        const stop = await box.get(name(other(side), 'stop'));
        if (stop !== null) {
          const s: unknown = parseJson(stop);
          const why = `${text(field(s, 'why')).slice(0, 2000)}`;
          throw field(s, 'kind') === 'failed' ? new Failed(why) : new Void(why);
        }
        guard();
        if (Date.now() > until) throw new Void(`the ${other(side)}'s side went silent (no "${m}" from it)`);
        await sleep(500);
      }
    },
  };
}

export async function playHalf(o: Half): Promise<Ended> {
  let s: Session | null = null;
  let from = Infinity;
  const { tell, hear } = marks(o.box, o.run, o.side, o.guard);
  const ended = (stopped: Ended['stopped']): Ended => ({ facts: s && from < Infinity ? s.facts(from) : noFacts(), usd: s?.usd() ?? null, stopped });
  try {
    s = await openSession({ side: o.side, bin: o.bin, plugin: o.plugin, home: o.home, mode: o.mode, guard: o.guard, ...(o.model !== undefined && { model: o.model }) });
    o.meter(s.usd);
    await (o.side === 'host' ? openRoom(o, s, tell, hear) : joinRoom(o, s, tell, hear));
    await sleep(2500); // the note that tells Claude how the room works goes in with the module's next look
    from = Date.now();
    await o.scenario.play[o.side](stage(o, s, from, tell, hear));
    await quiet(s, from, o.guard);
    await tell('quiet');
    await hear('quiet', o.watch + SETUP);
    const errors = s.facts(from).errors;
    if (errors.length) throw new Void(`Claude Code reported an error: ${errors[0] ?? ''}`);
    const done = ended(null);
    await s.type('/room leave');
    await sleep(2000);
    return done;
  } catch (x) {
    const why = (x instanceof Error ? x.message : String(x)).trim();
    const kind = x instanceof Failed ? 'failed' : 'void';
    await tell('stop', JSON.stringify({ kind, why })).catch(() => undefined);
    return ended({ kind, why });
  } finally {
    await s?.close(o.keep);
  }
}

/** What getting into the room needs to know; `names` when they aren't the live runs' own. */
export type Entering = Pick<Half, 'side' | 'apart' | 'via' | 'guard'> & { names?: Readonly<Record<Side, string>> };
type Tell = ReturnType<typeof marks>['tell'];
type Hear = ReturnType<typeof marks>['hear'];

/** The first thing `find` finds in the plugin's lines, or the plugin failed at `what`. */
export async function line<T>(o: Entering, s: Session, find: (text: string) => T | null, what: string, ms = SETUP): Promise<T> {
  for (const until = Date.now() + ms; Date.now() < until; await sleep(400)) {
    o.guard();
    for (const l of s.facts().lines) { const got = find(l.text); if (got !== null) return got; }
  }
  const drew = s.facts().lines.at(-1)?.text;
  throw new Failed(`${what} on the ${o.side}${drew === undefined ? '; sub-human drew no line' : `; its last line: ${drew}`}`);
}

export async function openRoom(o: Entering, s: Session, tell: Tell, hear: Hear): Promise<void> {
  await s.type(o.names ? `/room ${o.names.host}` : '/room');
  const code = await line(o, s, l => CODE.exec(l)?.[0] ?? null, '/room opened no room');
  if (o.apart) {
    await s.type(`/room invite ${(o.names ?? NAMES).guest} --${o.via}`);
    await tell('invite', await line(o, s, inviteIn, '/room invite made no invite'));
    const check = await hear('check', SETUP * 2);
    let card: string | null = null;
    for (const until = Date.now() + SETUP; card === null && Date.now() < until; await sleep(400)) card = cardIn(s.screen());
    if (card === null) throw new Failed('no Let in card showed on the host');
    if (!checksIn(card, code).includes(check)) throw new Failed('the check strings on the two sides differ, so nobody was let in');
    s.key('Enter');
  } else await tell('room', code);
  await hear('in', SETUP * 2);
}

export async function joinRoom(o: Entering, s: Session, tell: Tell, hear: Hear): Promise<void> {
  const name = (o.names ?? NAMES).guest;
  if (o.apart) {
    const invite = inviteIn(await hear('invite', SETUP * 2));
    if (invite === null) throw new Void('what the host sent is no invite');
    await s.type(`/room join ${invite} ${name}`);
    await tell('check', await line(o, s, l => checksIn(l, CODE.exec(invite)?.[0] ?? '')[0] ?? null, '/room join showed no check string'));
  } else {
    await hear('room', SETUP * 2);
    await s.type(`/room ${name}`);
  }
  await line(o, s, l => (new RegExp(`in ${CODE.source} as ${name}\\b`).test(l) ? l : null), 'nobody joined');
  await tell('in');
}

function stage(o: Half, s: Session, from: number, tell: Tell, hear: Hear): Stage {
  return {
    type: s.type,
    facts: () => s.facts(from),
    tell: m => tell(`play-${m}`),
    hear: async m => { await hear(`play-${m}`, o.watch + SETUP); },
    until: async seen => {
      for (const until = Date.now() + o.watch; Date.now() < until; await sleep(500)) {
        o.guard();
        const f = s.facts(from);
        if (f.errors.length) throw new Void(`Claude Code reported an error: ${f.errors[0] ?? ''}`);
        if (seen(f)) return true;
      }
      return false;
    },
  };
}

/** Wait until the session is quiet, or a minute at most: a turn begun after the point is what `wasted` counts. */
async function quiet(s: Session, from: number, guard: () => void): Promise<void> {
  let was = '', since = Date.now();
  for (const until = Date.now() + 60_000; Date.now() < until; await sleep(500)) {
    guard();
    const f = s.facts(from);
    const now = `${f.lines.length} ${f.tokens.total} ${f.turns.length} ${f.turns.at(-1)?.tools.length ?? 0}`;
    if (now !== was) { was = now; since = Date.now(); }
    if (Date.now() - since >= QUIET && f.turns.at(-1)?.ended !== false) return;
  }
}

/** A half's end as the other computer reads it: checked, and never trusted to be more than numbers and text. */
export function parseEnded(s: string): Ended | null {
  let raw: unknown = null;
  try { raw = parseJson(s); } catch { return null; }
  const f = parseFacts(field(raw, 'facts')), usd = field(raw, 'usd'), stop = field(raw, 'stopped');
  if (!f) return null;
  return { facts: f, usd: typeof usd === 'number' && usd >= 0 ? usd : null,
    stopped: stop ? { kind: field(stop, 'kind') === 'failed' ? 'failed' : 'void', why: text(field(stop, 'why')) } : null };
}

export function freshHome(): { home: string, clear(): void } {
  const home = fs.mkdtempSync(path.join(SHORT, 'shl-h-'));
  const clear = (): void => { undo.delete(clear); stopDaemon(home); remove(home); };
  undo.add(clear);
  return { home, clear };
}
