/**
 * round: every run of a round, one after the other, and what they come to. A run is one scenario on one version. With
 * two versions the runs alternate, old and new, so a slow hour or a warm cache falls on both alike.
 */
import type { Scenario, Side } from './scenario.ts';
import type { Version } from './plugin.ts';
import type { Mailbox } from './mailbox.ts';
import { memory } from './mailbox.ts';
import { scripted } from './rehearsal.ts';
import { freshHome, noFacts, parseEnded, playHalf } from './half.ts';
import type { Ended } from './half.ts';
import { Void, sleep } from './session.ts';
import { compare, score, summarize } from './score.ts';
import type { Comparison, Score, Summary } from './score.ts';
import { parseJson } from '../lib/io.ts';
import { field, text } from './transcript.ts';
import path from 'node:path';

export interface Plan { run: number, version: string, scenario: string }
export interface Run extends Plan { outcome: 'pass' | 'fail' | 'void', why: string, score: Score | null, usd: number | null, seconds: number, said: string[], lines: string[] }
export interface Setup {
  versions: readonly Version[]; scenarios: readonly Scenario[];
  bin: string; mode: string; via: string; watch: number;
  rehearse: string | null;
  keep: string | null;
  purse: Purse;
  say(line: string): void;
}

export function plan(versions: readonly string[], scenarios: readonly string[], runs: number): Plan[] {
  const out: Plan[] = [];
  for (let i = 0; i < runs; i++) {
    for (const scenario of scenarios) for (const version of i % 2 ? versions.toReversed() : versions) out.push({ run: out.length + 1, version, scenario });
  }
  return out;
}

/** What the round has cost, and its cap: checked while a session runs, and before each run. */
export class Purse {
  readonly cap: number | null;
  spent = 0;
  private dearest = 0;
  private readonly live = new Set<() => number | null>();
  constructor(cap: number | null) { this.cap = cap; }
  meter(usd: () => number | null): void { this.live.add(usd); }
  guard(): void {
    const now = this.spent + [...this.live].reduce((n, f) => n + (f() ?? 0), 0);
    if (this.cap !== null && now > this.cap) throw new Void(`the round passed its cap of $${this.cap.toFixed(2)}`);
  }
  /** A run's end: what it cost, or null when Claude Code never said. */
  add(usd: number | null): void { this.live.clear(); this.spent += usd ?? 0; this.dearest = Math.max(this.dearest, usd ?? 0); }
  /** Why the next run shouldn't start, or null. */
  refuse(): string | null {
    if (this.cap === null || this.spent + this.dearest <= this.cap) return null;
    return `another run would likely pass the cap of $${this.cap.toFixed(2)} ($${this.spent.toFixed(2)} spent)`;
  }
}

const find = <T>(xs: readonly T[], is: (x: T) => boolean, what: string): T => {
  const x = xs.find(is);
  if (x === undefined) throw new Error(`no ${what}`);
  return x;
};
const sum = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b);

async function half(o: Setup, p: Plan, side: Side, box: Mailbox, home: string, apart: boolean): Promise<Ended> {
  const scenario = find(o.scenarios, s => s.name === p.scenario, `scenario ${p.scenario}`);
  const version = find(o.versions, v => v.label === p.version, `version ${p.version}`);
  const reply = o.rehearse === null ? undefined : scenario.rehearse[o.rehearse]?.[side];
  const model = reply && await scripted(reply);
  try {
    return await playHalf({ side, run: p.run, scenario, box, home, apart, via: o.via, watch: o.watch, bin: o.bin, plugin: version.dir, mode: o.mode,
      keep: o.keep === null ? null : path.join(o.keep, `run-${p.run}-${p.version}-${side}.jsonl`),
      guard: () => { o.purse.guard(); }, meter: f => { o.purse.meter(f); }, ...(model && { model: model.url }) });
  } finally { model?.close(); }
}

/** Both sides here: one sub-human home, two sessions. */
export async function playHere(o: Setup, p: Plan): Promise<[Ended, Ended]> {
  const { home, clear } = freshHome();
  const box = memory();
  try { return await Promise.all([half(o, p, 'host', box, home, false), half(o, p, 'guest', box, home, false)]); } finally { clear(); }
}

/** The host's side of a run whose guest is on another computer. */
async function playAsHost(o: Setup, p: Plan, box: Mailbox): Promise<[Ended, Ended]> {
  await box.put(`r${p.run}.go`, JSON.stringify(p));
  const { home, clear } = freshHome();
  try {
    const host = await half(o, p, 'host', box, home, true);
    let guest: Ended | null = null;
    for (const until = Date.now() + 90_000; guest === null && Date.now() < until; await sleep(500)) guest = parseEnded(await box.get(`r${p.run}.end`) ?? '');
    return [host, guest ?? { facts: noFacts(), usd: null, stopped: { kind: 'void', why: 'the guest\'s computer never sent its side' } }];
  } finally { clear(); }
}

function judge(o: Setup, p: Plan, [host, guest]: readonly [Ended, Ended], seconds: number): Run {
  const usd = sum(host.usd, guest.usd);
  const stops = [host.stopped, guest.stopped].filter(s => s !== null);
  const evidence = { said: host.facts.turns.flatMap(t => t.said.map(s => s.text.slice(0, 300))), lines: [...host.facts.lines.map(l => `host: ${l.text}`), ...guest.facts.lines.map(l => `guest: ${l.text}`)].map(l => l.slice(0, 300)) };
  // one side's own fault passes to the other as the same words, so the first says it all
  const isVoid = stops.find(s => s.kind === 'void');
  if (isVoid) return { ...p, outcome: 'void', why: isVoid.why, score: null, usd, seconds, ...evidence };
  const s = score(find(o.scenarios, x => x.name === p.scenario, p.scenario), host.facts, guest.facts, stops[0]?.why ?? null);
  return { ...p, outcome: s.pass ? 'pass' : 'fail', why: s.why, score: s, usd, seconds, ...evidence };
}

export interface Round { runs: Run[], stopped: string | null }

/** Play a plan. `box` is the mailbox to the other computer, or null when both sides are here. */
export async function playRound(o: Setup, plans: readonly Plan[], box: Mailbox | null): Promise<Round> {
  const runs: Run[] = [];
  let stopped: string | null = null;
  for (const p of plans) {
    stopped = o.purse.refuse();
    if (stopped !== null) break;
    const began = Date.now();
    const run = judge(o, p, await (box ? playAsHost(o, p, box) : playHere(o, p)), 0);
    run.seconds = Math.round((Date.now() - began) / 1000);
    runs.push(run);
    o.purse.add(run.usd);
    o.say(runLine(run, plans.length));
    if (run.outcome === 'void' && runs.at(-2)?.outcome === 'void') { stopped = 'two runs in a row were void'; break; }
    if (run.usd === null && run.outcome !== 'void' && o.purse.cap !== null) { stopped = 'Claude Code gave no cost, so the cap can\'t be kept (--max-usd none runs without one)'; break; }
  }
  await box?.put('done', '1');
  return { runs, stopped };
}

/** The guest's computer: play the guest of each run the host starts, until it says the round is done. */
export async function playAsGuest(o: Setup, box: Mailbox, patience: number): Promise<number> {
  for (let run = 1; ; run++) {
    let go: string | null = null;
    for (const until = Date.now() + patience; go === null; await sleep(1000)) {
      if (await box.get('done') !== null) return run - 1;
      go = await box.get(`r${run}.go`);
      if (go === null && Date.now() > until) throw new Void('the host\'s computer went silent');
    }
    const raw: unknown = parseJson(go);
    // the host names a version and a scenario this computer already has; anything else plays nothing
    const p: Plan = { run, version: text(field(raw, 'version')), scenario: text(field(raw, 'scenario')) };
    const { home, clear } = freshHome();
    try {
      const end = await half(o, p, 'guest', box, home, true);
      o.purse.add(end.usd);
      await box.put(`r${run}.end`, JSON.stringify(end));
      o.say(`run ${run} ${p.version}: my side ${end.stopped ? `stopped: ${end.stopped.why}` : 'is done'}`);
    } finally { clear(); }
  }
}

export interface Tally { scenario: string, versions: Record<string, Summary>, comparison: Comparison | null }

/** Each scenario's runs summed up by version; `now` compared with `old` when there are two. */
export function tally(runs: readonly Run[], scenarios: readonly string[], labels: readonly string[]): Tally[] {
  return scenarios.map(scenario => {
    const of = (label: string): Summary => {
      const mine = runs.filter(r => r.scenario === scenario && r.version === label);
      return summarize(mine.flatMap(r => (r.score ? [r.score] : [])), mine.filter(r => r.outcome === 'void').length);
    };
    const versions = Object.fromEntries(labels.map(l => [l, of(l)]));
    const [now, old] = [versions.now, versions.old];
    return { scenario, versions, comparison: now && old ? compare(now, old) : null };
  });
}

export const kilo = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : String(Math.round(n)));
export function runLine(r: Run, of: number): string {
  const s = r.score;
  const counts = s ? `; ${s.wasted} wasted ${s.wasted === 1 ? 'turn' : 'turns'}, ${s.extra} extra ${s.extra === 1 ? 'line' : 'lines'}${s.overCap ? ' (over R41\'s 6 a person)' : ''}, ${kilo(s.tokens.total)} tokens` : '';
  return `run ${r.run}/${of} ${r.version} ${r.scenario}: ${r.outcome.toUpperCase()}, ${r.why}${counts}${r.usd === null ? '' : `, $${r.usd.toFixed(2)}`}, ${r.seconds}s`;
}
