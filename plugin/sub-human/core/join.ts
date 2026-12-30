// The rules a join follows, pure: a person's member name, and which room a bare /room joins (core/api.ts join):
// the room asked for; else the one open room (a member present), or with several the one this cwd last used, else none
// (they are listed); else the room this cwd last used, while the person is a member; else a new code. A room whose host
// is away counts as open only when this cwd has no last room: who its copy here shows may be long gone.
import type { RoomState } from './entries.js';
import { isHere } from './entries.js';
import type { Result } from './result.js';
import { err, ok } from './result.js';

/** The /room verbs, by their first word (commands/index.ts loads one file per verb). */
export const VERBS: readonly ['who', 'tasks', 'leave', 'kick', 'help', 'doctor', 'news', 'invite', 'join'] =
  ['who', 'tasks', 'leave', 'kick', 'help', 'doctor', 'news', 'invite', 'join'];
export type VerbName = (typeof VERBS)[number];

/** How the bare command's answer starts when it made a new room; the module reads the code after it. */
export const OPENED = 'You opened room ';
/** The room a /room answer says it just made, or null. */
export function openedCode(answer: string): string | null {
  return answer.startsWith(OPENED) ? (/^[a-z]+-\d{4}/.exec(answer.slice(OPENED.length))?.[0] ?? null) : null;
}

/**
 * The name an invite for nobody in particular carries, in the host's records and the room's log: no member can have it,
 * and it is still a name to every version that reads one.
 */
export const ANYONE = '*';
/** Said under a short line, which an older sub-human calls no invite line: its two install lines don't update it. */
const OLDER = 'If that says "not an invite line", your sub-human is older than 1.2.0. In a terminal: claude plugin marketplace update sub-human && claude plugin update sub-human@sub-human, then restart claude.';
/** What an invite's line is sent in: how to install sub-human, then the line, each to type on its own (R30). */
export const inviteText = (line: string): string => [
  'In Claude Code, type these one at a time. The first two install sub-human, best in a new session; skip them if you have it.',
  '/plugin marketplace add tatimblin/sub-human',
  '/plugin install sub-human@sub-human',
  `/room join ${line}`,
  ...(line.includes('#') ? [] : [OLDER]), // a long line, with its key after a #, is read by every version
].join('\n');

/** A member name: one lowercase word, so `NAME.CODE` reads one way. */
export const NAME: RegExp = /^[a-z0-9][a-z0-9_-]{0,31}$/;
/** Names that would read as a verb or as the room itself. */
export const RESERVED: ReadonlySet<string> = new Set(['room', 'all', 'claude', 'system', 'host', ...VERBS]);

/**
 * A person's own name as a member name: the first word, lowercased, accents and other marks dropped. A name ending in
 * `-<digits>` is none: that is how a second session's title reads (core/api.ts titleFor).
 */
export function nameFrom(text: string): string | null {
  const first = text.trim().split(/\s+/)[0] ?? '';
  const n = first.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9_-]/g, '').replace(/^[_-]+/, '').slice(0, 32);
  return NAME.test(n) && !RESERVED.has(n) && !/-\d+$/.test(n) ? n : null;
}

export type Pick = { readonly code: string; readonly fresh: boolean } | { readonly rooms: readonly string[] };

const open = (s: RoomState): boolean => s.members.some(isHere);

export function pick(o: {
  readonly rooms: ReadonlyMap<string, RoomState>;
  readonly name: string;
  readonly asked?: string;
  readonly last?: string;
  /** The rooms hosted elsewhere whose host doesn't answer now. */
  readonly away?: ReadonlySet<string>;
  readonly random: () => number;
}): Result<Pick> {
  if (o.asked !== undefined) {
    return o.rooms.has(o.asked) ? ok({ code: o.asked, fresh: false }) : err(`there is no room ${o.asked} on this machine. Type /room to open one.`);
  }
  const mine = o.last !== undefined && o.rooms.get(o.last)?.members.some(m => m.name === o.name && m.machine !== undefined && !m.kicked) ? o.last : undefined;
  const opened = [...o.rooms].filter(([, s]) => open(s)).map(([c]) => c).sort();
  const live = opened.filter(c => !o.away?.has(c));
  const from = live.length ? live : mine === undefined ? opened : [mine];
  const code = from.length > 1 ? from.find(c => c === mine) : from[0];
  if (code !== undefined) return ok({ code, fresh: false });
  if (from.length) return ok({ rooms: opened });
  for (let i = 0; i < 20; i++) {
    const fresh = newCode(o.random);
    if (!o.rooms.has(fresh)) return ok({ code: fresh, fresh: true });
  }
  return err('no free room code was found. Type /room again.');
}

const WORDS = [
  'otter', 'badger', 'beaver', 'bison', 'crane', 'dingo', 'egret', 'falcon', 'ferret', 'finch', 'gecko', 'heron', 'ibex',
  'koala', 'lemur', 'llama', 'lynx', 'macaw', 'marmot', 'mink', 'moose', 'newt', 'orca', 'osprey', 'panda', 'puffin',
  'quail', 'raven', 'seal', 'sloth', 'stoat', 'swan', 'tapir', 'toucan', 'vole', 'walrus', 'wombat', 'zebra',
];
/** A fresh room code; `random` is in [0, 1). */
export function newCode(random: () => number): string {
  const word = WORDS[Math.floor(random() * WORDS.length)] ?? 'vole';
  return `${word}-${String(Math.floor(random() * 10_000)).padStart(4, '0')}`;
}
