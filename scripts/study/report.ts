/** report: what a study's experiments come to: a table of what people went through, then what to change, ranked. */
import type { Experiment } from './experiment.ts';
import { clean, friction, milestones, tooSoon } from './recording.ts';
import type { End, Friction, Half } from './recording.ts';
import { tally } from './plans.ts';
import type { Tally } from './plans.ts';
import { isSituation, situation } from './situations.ts';
import type { Milestone } from './situations.ts';
import type { Next, Reading, Theme } from './researcher.ts';
import { median } from '../live/score.ts';

export interface About { at: string, plugin: string, hash: string, study: string, claude: string, model: string, computers: 1 | 2 }
export interface Result extends About {
  id: number; situation: string; host: string; guest: string; mode?: string; columns?: number; look?: string; question?: string;
  /** early: they said they were finished before anyone was in; only where getting in was the point. */
  sides: { side: string, name: string, end: End, early: boolean, why: string, turns: number, tokens: number, friction: Friction }[];
  milestones: Partial<Record<Milestone, number>>; seconds: number; usd: number; broke: string | null;
  /** What the room itself held of plans at the end, where the situation is about one. */
  plans?: Tally;
}
export interface Read extends Reading { session: number, usd: number }

export function resultOf(x: Experiment, halves: readonly Half[], about: About): Result {
  const all = halves.flatMap(h => h.happenings), { goals: _, ...rest } = x, s = isSituation(x.situation) ? situation(x.situation) : null;
  const early = s?.starts === 'apart' && s.alone !== true ? tooSoon(all) : [];
  return { ...rest, ...about, ...(s?.plans === true && { plans: tally(all.flatMap(h => (h.kind === 'room' && h.side === 'host' ? [h.fact] : []))) }),
    sides: halves.filter(h => h.end !== 'alone').map(h => ({ side: h.side, name: h.name, end: h.end, early: early.includes(h.side), why: clean(h.why), turns: h.turns, tokens: h.tokens, friction: friction(h) })),
    milestones: milestones(all), seconds: Math.round(Math.max(0, ...all.map(a => a.at)) / 1000),
    usd: halves.reduce((n, h) => n + h.usd.claude + h.usd.person, 0),
    broke: halves.length === 0 ? 'no side was played' : halves.map(h => h.broke).find(b => b !== null) ?? null };
}

export interface Ranked extends Theme { sessions: number[], both: number, cost: number, quotes: { session: number, side: string, quote: string }[] }
/** Themes with what the script can count of them, the one that cost the most people the most first. */
export function rank(themes: readonly Theme[], reads: readonly Read[]): Ranked[] {
  const problems = new Map(reads.flatMap(r => r.problems.map(p => [p.id, { p, session: r.session, reader: p.id.replace(/^\d+([ab]).*$/, '$1') }] as const)));
  const notes = new Map(reads.flatMap(r => r.notes.map(n => [n.id, n] as const)));
  return themes.map((t): Ranked => {
    const mine = t.problems.flatMap(id => { const x = problems.get(id); return x ? [x] : []; });
    const sessions = [...new Set(mine.map(x => x.session))].sort((a, b) => a - b);
    const both = sessions.filter(s => new Set(mine.filter(x => x.session === s).map(x => x.reader)).size > 1).length;
    const worst = sessions.map(s => Math.max(...mine.filter(x => x.session === s).map(x => x.p.cost)));
    const seen = new Set<string>();
    const quotes = mine.toSorted((a, b) => b.p.cost - a.p.cost).flatMap(x => x.p.notes.flatMap(id => { const n = notes.get(id); if (!n || seen.has(n.quote)) return []; seen.add(n.quote); return [{ session: x.session, side: n.side, quote: n.quote }]; }));
    return { ...t, sessions, both, cost: worst.reduce((n, c) => n + c, 0), quotes };
  }).toSorted((a, b) => b.cost - a.cost || b.sessions.length - a.sessions.length);
}

/** How sure: how many sessions showed it, and whether both researchers saw it on their own. */
export const sure = (r: Ranked): string => (r.sessions.length >= 5 && r.both >= 2 ? 'high' : r.sessions.length >= 3 || r.both >= 2 ? 'medium' : 'low');

export function report(results: readonly Result[], reads: readonly Read[], sorted: { themes: readonly Theme[], next: readonly Next[] }): string {
  const fair = results.filter(r => r.broke === null), kinds = [...new Set(fair.map(r => r.situation))];
  const mid = (xs: readonly number[]): string => (xs.length ? String(Math.round(median(xs) * 10) / 10) : '');
  const rows = kinds.map(k => {
    const mine = fair.filter(r => r.situation === k), sides = mine.flatMap(r => r.sides), of = (f: (x: Friction) => number): string => mid(sides.map(s => f(s.friction)));
    const joined = mine.flatMap(r => (r.milestones.in === undefined ? [] : [r.milestones.in / 60_000]));
    return `| ${k} | ${mine.length} | ${sides.filter(s => s.end === 'done').length} of ${sides.length} | ${sides.filter(s => s.early).length} | ${mid(joined)} | ${of(x => x.steps)} | ${of(x => x.asks)} | ${of(x => x.waited)} | ${of(x => x.words)} | ${of(x => x.deadEnds)} | ${of(x => x.lookups)} | ${of(x => x.unhappy)} |`;
  });
  const plans = fair.flatMap(r => (r.plans === undefined ? [] : [`| ${r.id} | ${r.situation} | ${r.plans.plans} | ${r.plans.versions} | ${r.plans.asked} | ${r.plans.changes} | ${r.plans.agreed.join(', ') || 'none'} | ${r.milestones.agreed === undefined ? '' : mid([r.milestones.agreed / 60_000])} | ${r.sides.filter(s => s.end === 'done').length} of ${r.sides.length} |`]));
  const ranked = rank(sorted.themes, reads);
  /** Where a theme showed: by situation, and by how Claude Code draws, since the two don't behave alike. */
  const where = (r: Ranked): string => {
    const mine = fair.filter(x => r.sessions.includes(x.id)), by = (f: (x: Result) => string): string => [...new Set(mine.map(f))].map(k => `${k} ${mine.filter(x => f(x) === k).length} of ${fair.filter(x => f(x) === k).length}`).join(', ');
    return `${by(x => x.situation)}; ${by(x => x.look ?? 'classic')}`;
  };
  return [
    `# sub-human study: ${fair.length} experiments`, '',
    `Versions: ${[...new Set(fair.map(r => r.plugin))].join(', ')}. Model: ${[...new Set(fair.map(r => r.model))].join(', ')}. $${(results.reduce((n, r) => n + r.usd, 0) + reads.reduce((n, r) => n + r.usd, 0)).toFixed(2)} by Claude Code's estimate. ${results.length - fair.length} more broke and count for nothing.`, '',
    '## What people went through', '', 'Medians a person, except minutes to be in, a session. Too soon: people who said they were finished before anyone was in.', '',
    '| situation | sessions | finished | too soon | minutes to be in | steps | questions | seconds waiting | words to read | dead ends | had to find out | unhappy moments |', '|---|---|---|---|---|---|---|---|---|---|---|---|', ...rows, '',
    ...(plans.length ? ['## Getting to one plan', '', 'What the room itself held at the end. Believed: people who said they were finished.', '',
      '| session | situation | plans | versions | times asked | changes asked | agreed | minutes to agreed | believed |', '|---|---|---|---|---|---|---|---|---|', ...plans, ''] : []),
    '## What to change', '',
    ...ranked.flatMap((r, i) => [`### ${i + 1}. ${r.title}`, '', `- Seen in ${r.sessions.length} of ${fair.length} sessions (${r.sessions.join(', ')}), by both researchers in ${r.both}. Sure: ${sure(r)}. Cost: ${r.cost}. Area: ${r.area}.`, `- Where: ${where(r)}.`, `- Change: ${r.change}`, `- Just works: ${r.ideal}`, `- Doubt: ${r.doubt}`, ...r.quotes.slice(0, 5).map(q => `- Session ${q.session}, ${q.side}: "${q.quote}"`), '']),
    '## What to play next', '', ...sorted.next.map(n => `- ${n.situation}: ${n.change}. ${n.question}`), '',
  ].join('\n');
}
