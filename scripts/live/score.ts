/**
 * score: what a run counts for, and whether one version beats another over several. Four counts, most telling first:
 *   passes   runs that did what the scenario asks
 *   wasted   turns Claude took, on both sides, beyond what a perfect run needs
 *   extra    lines the plugin drew, on both sides, beyond what a perfect run needs
 *   tokens   what both Claudes handled, cached tokens counted in full, so it doesn't matter which run warmed the cache
 */
import type { Scenario, Verdict } from './scenario.ts';
import { addTokens } from './transcript.ts';
import type { Facts, Tokens } from './transcript.ts';

/** At most this many plugin lines a person in one scene (PRD R41). */
export const LINES_CAP = 6;
/** Fewer fair runs than this on either side decide nothing. */
export const ENOUGH = 3;
/** Passes differ clearly when chance alone would give that much difference less often than this. */
export const CHANCE = 0.1;
/** Tokens closer than this share of the old version's are the same: like runs differ by a few in a thousand by themselves. */
export const TOKENS_MATTER = 0.05;

export interface Score { pass: boolean, why: string, turns: number, wasted: number, lines: number, extra: number, overCap: boolean, tokens: Tokens }

export function score(s: Scenario, host: Facts, guest: Facts, failed: string | null = null): Score {
  const v: Verdict = failed === null ? s.judge(host, guest) : { pass: false, why: failed };
  const over = (n: number, need: number): number => Math.max(0, n - need);
  return {
    ...v,
    turns: host.turns.length + guest.turns.length,
    wasted: over(host.turns.length, s.needs.host.turns) + over(guest.turns.length, s.needs.guest.turns),
    lines: host.lines.length + guest.lines.length,
    extra: over(host.lines.length, s.needs.host.lines) + over(guest.lines.length, s.needs.guest.lines),
    overCap: Math.max(host.lines.length, guest.lines.length) > LINES_CAP,
    tokens: addTokens(host.tokens, guest.tokens),
  };
}

/** One version's fair runs of one scenario, and how many more were void. */
export interface Summary { runs: number, voids: number, passes: number, wasted: number[], extra: number[], tokens: number[] }
export const summarize = (scores: readonly Score[], voids: number): Summary => ({
  runs: scores.length, voids, passes: scores.filter(s => s.pass).length,
  wasted: scores.map(s => s.wasted), extra: scores.map(s => s.extra), tokens: scores.map(s => s.tokens.total),
});
export const median = (xs: readonly number[]): number => {
  const s = xs.toSorted((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] ?? 0 : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
};

const choose = (n: number, k: number): number => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
/** The chance of at least `a` passes landing in n runs, the rest in m, when both are equally good (Fisher, one side). */
export function chance(a: number, n: number, b: number, m: number): number {
  const all = a + b;
  let p = 0;
  for (let k = a; k <= Math.min(n, all); k++) if (all - k <= m) p += choose(n, k) * choose(m, all - k) / choose(n + m, all);
  return p;
}

export type Call = 'better' | 'worse' | 'same' | 'unclear';
export interface Comparison { verdict: Call, by: string, passes: Call, wasted: Call, extra: Call, tokens: Call }

/** Fewer is better, and only a clean split counts: every run of one below every run of the other, by a share that matters. */
function fewer(now: readonly number[], old: readonly number[], matters = 0): Call {
  if (Math.abs(median(now) - median(old)) < matters * median(old)) return 'same';
  if (Math.max(...now) < Math.min(...old)) return 'better';
  if (Math.min(...now) > Math.max(...old)) return 'worse';
  return median(now) === median(old) ? 'same' : 'unclear';
}

/**
 * `now` against `old`. The first count with a clear difference decides, in the order above; passes that differ, but not
 * clearly, decide nothing and let nothing below them decide either: more runs would.
 */
export function compare(now: Summary, old: Summary): Comparison {
  const few = now.runs < ENOUGH || old.runs < ENOUGH;
  const rate = now.passes / (now.runs || 1) - old.passes / (old.runs || 1);
  const clear = rate > 0 ? chance(now.passes, now.runs, old.passes, old.runs) <= CHANCE : chance(old.passes, old.runs, now.passes, now.runs) <= CHANCE;
  const each = {
    passes: few ? 'unclear' : rate === 0 ? 'same' : !clear ? 'unclear' : rate > 0 ? 'better' : 'worse',
    wasted: few ? 'unclear' : fewer(now.wasted, old.wasted),
    extra: few ? 'unclear' : fewer(now.extra, old.extra),
    tokens: few ? 'unclear' : fewer(now.tokens, old.tokens, TOKENS_MATTER),
  } as const satisfies Record<string, Call>;
  if (few) return { ...each, verdict: 'unclear', by: `fewer than ${ENOUGH} fair runs of each` };
  if (each.passes === 'unclear') return { ...each, verdict: 'unclear', by: 'the passes differ, but by no more than luck could' };
  const order = [['passes', each.passes], ['wasted turns', each.wasted], ['extra lines', each.extra], ['tokens', each.tokens]] as const;
  const first = order.find(([, c]) => c === 'better' || c === 'worse');
  if (first) return { ...each, verdict: first[1], by: first[0] };
  return { ...each, verdict: 'same', by: 'no count differs clearly' };
}
