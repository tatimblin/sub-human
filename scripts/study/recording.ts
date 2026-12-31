/**
 * recording: everything one experiment left behind, both sides on one clock, and what can be counted in it. What a
 * person met is counted from what they did and what their screen and Claude Code's own record show; nothing here asks
 * a Claude for an opinion.
 */
import os from 'node:os';
import type { Side } from '../live/scenario.ts';
import { SHORT_INVITE } from '../live/half.ts';
import { field, list, text } from '../live/transcript.ts';
import { DOES as DOINGS, FEELS as FEELINGS } from './person.ts';
import type { Act } from './person.ts';
import { DID, told } from './plans.ts';
import type { Fact } from './plans.ts';
import type { Milestone } from './situations.ts';

/** One thing that happened on one side; at is in ms since the experiment began, on the host's clock. */
export type Happening = { at: number, side: Side } & (
  | { kind: 'act', act: Act, came: string }
  | { kind: 'screen', lines: string[] }
  | { kind: 'chat', text: string }
  | { kind: 'line', text: string }
  | { kind: 'card', text: string }
  | { kind: 'note', text: string }
  | { kind: 'room', fact: Fact });

/** A happening before it has a time and a side. */
export type What = Happening extends infer H ? H extends Happening ? Omit<H, 'at' | 'side'> : never : never;
export type End = 'done' | 'gave up' | 'ran out' | 'alone';
/** One side of an experiment, as its computer hands it over. */
export interface Half { side: Side, name: string, end: End, why: string, happenings: Happening[], turns: number, tokens: number, usd: { claude: number, person: number }, broke: string | null }

export interface Friction {
  /** Things the person had to do: typing, keys, clicks, copies, chat messages. */
  steps: number;
  commands: number;
  /** Question cards put in front of them. */
  asks: number;
  /** Seconds they chose to sit and wait. */
  waited: number;
  /** Words sub-human's own lines gave them to read. */
  words: number;
  /** sub-human said no, or what they did led nowhere. */
  deadEnds: number;
  /** Times they had to go and find out: asked the other person, opened the web page, ran help or doctor. */
  lookups: number;
  /** Acts done while confused, annoyed or stuck. */
  unhappy: number;
}

const NO = /\b(?:nobody joined|no invite was made|not joined|did not join|didn't|can't|cannot|couldn't|expired|refused|failed|not a |isn't|no longer|no joiner|nothing was)\b/i;
export const isNo = (line: string): boolean => NO.test(line);
export const NOWHERE = 'nothing happened';
const quiet = new Set(['wait', 'done', 'give_up']);

export function friction(h: Half): Friction {
  const acts = h.happenings.filter(x => x.kind === 'act');
  const lines = h.happenings.filter(x => x.kind === 'line');
  const did = acts.filter(x => !quiet.has(x.act.does));
  const asksOther = (a: Act): boolean => a.does === 'chat' && /\?/.test(a.what);
  return {
    steps: did.length,
    commands: did.filter(x => x.act.does === 'type' && x.act.what.startsWith('/')).length,
    asks: h.happenings.filter(x => x.kind === 'card').length,
    waited: Math.round(acts.reduce((n, x, i) => n + (x.act.does === 'wait' ? ((acts[i + 1]?.at ?? x.at) - x.at) / 1000 : 0), 0)),
    words: lines.reduce((n, x) => n + x.text.split(/\s+/).filter(w => w !== '').length, 0),
    deadEnds: lines.filter(x => isNo(x.text)).length + acts.filter(x => x.came.startsWith(NOWHERE)).length,
    lookups: did.filter(x => x.act.does === 'read_page' || asksOther(x.act) || /^\/room (?:help|doctor)\b/.test(x.act.what)).length,
    unhappy: acts.filter(x => ['confused', 'annoyed', 'stuck'].includes(x.act.feels)).length,
  };
}

const CODE = String.raw`[a-z]+-\d{4}`;
/** From "Tell the host" until sub-human says they are in, or that nothing came of it. */
export function joining(lines: readonly string[]): boolean {
  const asked = lines.findLastIndex(l => l.startsWith('Tell the host:'));
  return asked >= 0 && !lines.slice(asked + 1).some(l => new RegExp(`\\bin ${CODE} as `).test(l) || isNo(l));
}
/** Who joins whom: the guest dials, except where two share a computer, and whoever opened the room second joins. */
function joiner(all: readonly Happening[]): Side {
  const lines = all.filter(x => x.kind === 'line'), dialled = lines.findLast(x => x.text.startsWith('Tell the host:'));
  if (dialled) return dialled.side;
  return lines.find(x => /\bopened room /.test(x.text))?.side === 'guest' && !lines.some(x => x.side === 'host' && /\bopened room /.test(x.text)) ? 'host' : 'guest';
}

/** An invite in a text, short or long, whole or cut. */
export const hasInvite = (s: string): boolean => new RegExp(`\\b${SHORT_INVITE.replace('{26}', '{8,26}')}\\b|://\\S+#\\S`).test(s);
const SIGNS: readonly [Milestone, (x: Happening, joins: Side) => boolean][] = [
  ['room', x => x.kind === 'line' && new RegExp(`(?:opened room ${CODE}|in ${CODE} as )`).test(x.text)],
  ['invite', x => (x.kind === 'line' && x.text.includes('/room join ') && hasInvite(x.text)) || (x.kind === 'note' && x.text.startsWith('copied') && x.text.includes('/room join'))],
  ['sent', x => x.kind === 'chat' && x.side === 'host' && hasInvite(x.text)],
  ['dialled', x => x.kind === 'line' && /^Tell the host:/.test(x.text)],
  ['asked', x => x.kind === 'card' && x.side === 'host' && /\bLet .* into /.test(x.text)],
  ['in', (x, joins) => x.kind === 'line' && x.side === joins && new RegExp(`\\bin ${CODE} as `).test(x.text)],
  ['agreed', x => x.kind === 'room' && (x.fact.did === 'all agreed' || x.fact.did === 'accepted')],
];
/** When each milestone first showed, in ms. */
export function milestones(all: readonly Happening[]): Partial<Record<Milestone, number>> {
  const out: Partial<Record<Milestone, number>> = { start: 0 }, joins = joiner(all);
  for (const x of all.toSorted((a, b) => a.at - b.at)) for (const [m, is] of SIGNS) if (out[m] === undefined && is(x, joins)) out[m] = x.at;
  return out;
}

/** The sides that said they were finished while nobody was in yet: what they believed and what was so differ. */
export function tooSoon(all: readonly Happening[]): Side[] {
  const got = milestones(all).in ?? Infinity;
  return (['host', 'guest'] as const).filter(s => all.some(x => x.side === s && x.kind === 'act' && x.act.does === 'done' && x.at < got));
}

const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Takes this computer's own names and paths out of a text, and cuts an invite's secret: recordings may be quoted. */
export function clean(s: string): string {
  const home = os.homedir(), user = os.userInfo().username, host = os.hostname();
  let out = s.replace(/(#[0-9a-z]{6})[0-9a-z]{20,}/g, '$1…').replace(/(iroh:\/\/[0-9a-f]{6})[0-9a-f]{20,}/g, '$1…')
    .replace(new RegExp(`\\b(${CODE}-[0-9a-z]{4})[0-9a-z]{8,22}\\b`, 'g'), '$1…');
  for (const [from, to] of [[home, '~'], [host, 'this-computer'], [host.replace(/\.local$/, ''), 'this-computer'], [user, 'someone']] as const) {
    if (from.length > 3) out = out.split(from).join(to);
  }
  return out.replace(/\b(?:100|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2,3}\b/g, 'an-address');
}

/** The recording as a researcher reads it: one line a happening, in order. */
export function script(halves: readonly Half[]): string {
  const name = Object.fromEntries(halves.map(h => [h.side, h.name.toUpperCase()]));
  const all = halves.flatMap(h => h.happenings).toSorted((a, b) => a.at - b.at);
  const rows = all.flatMap((x): string[] => {
    const who = `[${clock(x.at)}] ${name[x.side] ?? x.side}`;
    if (x.kind === 'act') {
      const what = x.act.until === '' ? x.act.what : `${x.act.what} … ${x.act.until}`;
      return [`${who} sees: ${x.act.sees}`, `${who} thinks: ${x.act.thinks}`, `${who} (${x.act.feels}) does ${x.act.does}: ${what}${x.came === '' ? '' : ` -> ${x.came}`}`];
    }
    if (x.kind === 'chat') return [`${who} writes in the chat: ${x.text}`];
    if (x.kind === 'card') return [`${who} gets a question card: ${x.text}`];
    if (x.kind === 'note') return [`${who} (moderator): ${x.text}`];
    if (x.kind === 'line') return []; // on the screen already
    if (x.kind === 'room') return x.side === 'host' ? [`[${clock(x.at)}] (the room's own record) ${told(x.fact)}`] : []; // both sides hold the same log
    return x.lines.map(l => `${who} screen | ${l}`);
  });
  return clean(rows.join('\n'));
}

/** A half another computer sent, checked field by field. */
export function parseHalf(raw: unknown): Half | null {
  const side = field(raw, 'side'), end = (['done', 'gave up', 'ran out', 'alone'] as const).find(e => e === field(raw, 'end'));
  if ((side !== 'host' && side !== 'guest') || !end) return null;
  const n = (o: unknown): number => (typeof o === 'number' && Number.isFinite(o) ? o : 0);
  const usd = field(raw, 'usd');
  const happenings = list(field(raw, 'happenings')).flatMap((x): Happening[] => {
    const at = n(field(x, 'at')), kind = field(x, 'kind');
    if (kind === 'chat' || kind === 'line' || kind === 'card' || kind === 'note') return [{ at, side, kind, text: text(field(x, 'text')) }];
    if (kind === 'screen') return [{ at, side, kind, lines: list(field(x, 'lines')).map(text) }];
    const act = field(x, 'act'), fact = field(x, 'fact'), did = DID.find(d => d === field(fact, 'did'));
    if (kind === 'room' && did) { const f = (k: string): string => text(field(fact, k)); return [{ at, side, kind, fact: { did, who: f('who'), by: f('by'), plan: f('plan'), version: n(field(fact, 'version')), said: f('said') } }]; }
    if (kind !== 'act') return [];
    const s = (k: string): string => text(field(act, k));
    return [{ at, side, kind, came: text(field(x, 'came')), act: { sees: s('sees'), thinks: s('thinks'), what: s('what'), until: s('until'),
      feels: FEELINGS.find(f => f === s('feels')) ?? 'unsure', does: DOINGS.find(d => d === s('does')) ?? 'wait' } }];
  });
  const broke = field(raw, 'broke');
  return { side, name: text(field(raw, 'name')), end, why: text(field(raw, 'why')), happenings, turns: n(field(raw, 'turns')), tokens: n(field(raw, 'tokens')),
    usd: { claude: n(field(usd, 'claude')), person: n(field(usd, 'person')) }, broke: typeof broke === 'string' ? broke : null };
}
