#!/usr/bin/env node
/**
 * live: scored live runs of sub-human (docs/TESTING.md §9). Two real, interactive Claude Code sessions play a scenario
 * (scripts/live/scenarios/) several times on the plugin under test, and each run is scored from Claude Code's own
 * records. The scenarios and the scoring come from this checkout, the plugin from wherever --plugin says.
 *
 *   npm run live -- --plugin REF [--against REF]             both sides on this computer
 *   npm run live -- host --listen ADDRESS[:PORT] --plugin REF [--against REF]
 *   npm run live -- join http://ADDRESS:PORT/KEY --plugin REF [--against REF]
 *                                                            one side on each of two computers: host prints the join
 *   npm run live -- compare OLD.json NEW.json                two results' versions, when one judge scored both
 *
 *   REF             a commit, branch or tag of this repo, or a folder with a checkout
 *   --against REF   the version to beat; the two take turns
 *   --runs N        runs of each version of each scenario (3; fewer fair ones than that decide nothing)
 *   --max-usd N     stop when the round's sessions have cost this much by Claude Code's own estimate (5; or none)
 *   --scenario A,B  only these
 *   --watch S       how long a run may take to pass, in seconds (120)
 *   --mode MODE     the sessions' permission mode (auto)
 *   --via WAY       two computers: how the invite connects them, iroh, public, tailnet or ssh (iroh)
 *   --key KEY       two computers: the mailbox's key, instead of a random one
 *   --out DIR       where results go (scripts/live/results, gitignored)
 *   --rehearse [good|post]
 *                   the real Claude Code and plugin with a scripted model: free, no sign-in, checks only the harness
 *
 * It uses your own Claude plan. The Claude Code is the pinned one (scripts/lib/claude-bin.ts), or
 * SUB_HUMAN_CLAUDE_BIN. Needs tmux. Exit 0: the round finished (whatever it found), 1: it didn't, 2: bad arguments.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { REPO } from './lib/paths.ts';
import { parseJson } from './lib/io.ts';
import { claudeBin, versionOf } from './lib/claude-bin.ts';
import { dial, parseListen, serve } from './live/mailbox.ts';
import type { Mailbox, Served } from './live/mailbox.ts';
import { judgeHash, take } from './live/plugin.ts';
import type { Version } from './live/plugin.ts';
import { Purse, kilo, plan, playAsGuest, playRound, tally } from './live/round.ts';
import type { Run, Setup, Tally } from './live/round.ts';
import { compare, median } from './live/score.ts';
import type { Comparison, Summary } from './live/score.ts';
import { pick } from './live/scenarios/index.ts';
import type { Scenario } from './live/scenario.ts';
import { Void, remove, serverOf, sleep, undo } from './live/session.ts';
import { hasTmux, running } from './live/terminal.ts';
import { field, list, text } from './live/transcript.ts';

export const RESULTS: string = path.join(REPO, 'scripts', 'live', 'results');
const VIAS = ['iroh', 'public', 'tailnet', 'ssh'];
/** How long each computer waits for the other to turn up. */
const PATIENCE = 30 * 60_000;

export interface Args {
  command: 'run' | 'host' | 'join' | 'compare'; rest: string[];
  plugin: string; against: string | null; runs: number; maxUsd: number | null; scenarios: Scenario[];
  watch: number; mode: string; via: string; listen: { host: string, port: number } | null; key: string | null; out: string; rehearse: string | null;
}

export function parse(argv: readonly string[]): Args | { error: string } {
  const o = { type: 'string' } as const;
  let got;
  try {
    // --rehearse alone means good
    const args = argv.flatMap((a, i) => (a === '--rehearse' && !/^(?:good|post)$/.test(argv[i + 1] ?? '') ? ['--rehearse=good'] : [a]));
    got = parseArgs({ args, allowPositionals: true, options: { plugin: o, against: o, runs: o, 'max-usd': o, scenario: o, watch: o, mode: o, via: o, listen: o, key: o, out: o, rehearse: o } });
  } catch (x) { return { error: x instanceof Error ? x.message : String(x) }; }
  const f = got.values, [first = 'run', ...rest] = got.positionals;
  if (first !== 'run' && first !== 'host' && first !== 'join' && first !== 'compare') return { error: `no command "${first}"; there is host, join and compare, or none` };
  const wants = { run: 0, host: 0, join: 1, compare: 2 }[first];
  if (rest.length !== wants) return { error: first === 'join' ? 'join takes the mailbox address the host\'s computer printed' : first === 'compare' ? 'compare takes two result.json files, the old one first' : `${rest[0] ?? ''} is one word too many` };
  const number = (name: 'runs' | 'watch', d: number, min: number, max: number): number | null => {
    const n = f[name] === undefined ? d : Number(f[name]);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  const runs = number('runs', 3, 1, 50), watch = number('watch', 120, 10, 1800);
  if (runs === null) return { error: '--runs takes a whole number from 1 to 50' };
  if (watch === null) return { error: '--watch takes seconds, 10 to 1800' };
  const maxUsd = f['max-usd'] === 'none' ? null : Number(f['max-usd'] ?? 5);
  if (maxUsd !== null && !(maxUsd > 0)) return { error: '--max-usd takes an amount above 0, or none' };
  const scenarios = pick(f.scenario?.split(',') ?? null);
  if ('error' in scenarios) return scenarios;
  if (first !== 'compare' && f.plugin === undefined) return { error: '--plugin says which version to test: a commit, branch or tag, or a folder' };
  const via = f.via ?? 'iroh';
  if (!VIAS.includes(via)) return { error: `--via takes ${VIAS.join(', ')}` };
  const listen = f.listen === undefined ? null : parseListen(f.listen);
  if (listen && 'error' in listen) return listen;
  if (first === 'host' && !listen) return { error: 'host needs --listen, this computer\'s own Tailscale address (tailscale ip -4)' };
  return { command: first, rest, plugin: f.plugin ?? '', against: f.against ?? null, runs, maxUsd, scenarios, watch, mode: f.mode ?? 'auto', via, listen, key: f.key ?? null, out: path.resolve(f.out ?? RESULTS), rehearse: f.rehearse ?? null };
}

export interface Result {
  schema: 1; at: string; judge: string; judgeCommit: string; rehearsal: string | null; computers: 1 | 2;
  claude: { host: string | null, guest: string | null }; mode: string; via: string | null; watch: number;
  versions: Omit<Version, 'dir'>[]; planned: number; stopped: string | null; usd: number; runs: Run[]; tally: Tally[];
}

const row = (name: string, s: Summary): string => {
  const range = (xs: readonly number[], f: (n: number) => string): string => (xs.length ? `${f(median(xs))} (${f(Math.min(...xs))} to ${f(Math.max(...xs))})` : 'none');
  return `| ${name} | ${s.passes} of ${s.runs}${s.voids ? `, ${s.voids} void` : ''} | ${range(s.wasted, String)} | ${range(s.extra, String)} | ${range(s.tokens, kilo)} |`;
};
const verdictLine = (c: Comparison): string => `**${c.verdict}** than the old version, by ${c.by}. Passes: ${c.passes}; wasted turns: ${c.wasted}; extra lines: ${c.extra}; tokens: ${c.tokens}.`
  .replace(/^\*\*(same|unclear)\*\* than the old version, by /, (_, v: string) => `**${v === 'same' ? 'No clear difference' : 'Undecided'}**: `);

/** The result for a person: Markdown, a table a scenario, then a line a run. */
export function report(r: Result): string {
  const v = r.versions.map(x => `- ${x.label}: ${x.version}, ${x.commit?.slice(0, 8) ?? 'a folder'} (${x.ref})`);
  const tables = r.tally.flatMap(t => ['', `## ${t.scenario}`, '', '| version | passed | wasted turns | extra lines | tokens |', '|---|---|---|---|---|',
    ...Object.entries(t.versions).map(([name, s]) => row(name, s)), ...(t.comparison ? ['', verdictLine(t.comparison)] : [])]);
  return [
    `# sub-human live runs, ${r.at}${r.rehearsal === null ? '' : ` (REHEARSAL "${r.rehearsal}": a scripted model, no Claude)`}`, '',
    ...v, `- Claude Code ${[...new Set([r.claude.host, r.claude.guest])].join(' and ')}, ${r.mode} mode, ${r.computers === 1 ? 'one computer' : `two computers over ${r.via ?? ''}`}`,
    `- ${r.runs.length} of ${r.planned} runs, $${r.usd.toFixed(2)} by Claude Code's estimate${r.stopped === null ? '' : `; stopped early: ${r.stopped}`}`,
    ...tables, '', '## Runs', '',
    ...r.runs.map(x => `- ${x.run} ${x.version} ${x.scenario}: **${x.outcome}**, ${x.why.split('\n').join(' / ')}`), '',
  ].join('\n');
}

/** Two results' first versions, scenario by scenario, or why they can't be compared. */
export function compareResults(old: unknown, now: unknown): { lines: string[] } | { error: string } {
  for (const [k, what] of [['judge', 'different scenarios or scoring'], ['rehearsal', 'a rehearsal and a live round, or two kinds of rehearsal'], ['mode', 'different permission modes'], ['computers', 'one computer and two'], ['watch', 'different --watch times']] as const) {
    if (field(old, k) !== field(now, k)) return { error: `these can't be compared: ${what}` };
  }
  if (JSON.stringify(field(old, 'claude')) !== JSON.stringify(field(now, 'claude'))) return { error: 'these can\'t be compared: different Claude Code versions' };
  const summaries = (r: unknown): Map<string, Summary> => new Map(list(field(r, 'tally')).flatMap(t => {
    const s = field(field(t, 'versions'), 'now');
    const nums = (k: string): number[] => list(field(s, k)).filter(n => typeof n === 'number');
    const n = (k: string): number => Number(field(s, k) ?? 0);
    return s ? [[text(field(t, 'scenario')), { runs: n('runs'), voids: n('voids'), passes: n('passes'), wasted: nums('wasted'), extra: nums('extra'), tokens: nums('tokens') }]] : [];
  }));
  const a = summaries(old), lines: string[] = [];
  for (const [name, s] of summaries(now)) { const was = a.get(name); if (was) lines.push(`${name}: ${verdictLine(compare(s, was))}`); }
  return lines.length ? { lines } : { error: 'these have no scenario in common' };
}

const say = (line: string): void => { process.stdout.write(`${line}\n`); };
const fail = (why: string, code = 1): number => { process.stderr.write(`live: ${why}\n`); return code; };
const git = (...args: string[]): string => spawnSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).stdout.trim();

async function main(argv: readonly string[]): Promise<number> {
  const a = parse(argv);
  if ('error' in a) return fail(a.error, 2);
  if (a.command === 'compare') {
    const [old, now] = a.rest.map((f): unknown => parseJson(fs.readFileSync(f, 'utf8')));
    const c = compareResults(old, now);
    if ('error' in c) return fail(c.error);
    for (const l of c.lines) say(l);
    return 0;
  }
  if (!hasTmux()) return fail('tmux isn\'t installed, and the sessions run in it');
  const mine = a.command === 'run' ? ['host', 'guest'] as const : a.command === 'host' ? ['host'] as const : ['guest'] as const;
  const busy = mine.map(serverOf).find(running);
  if (busy !== undefined) return fail(`another round is running here, or one was killed: tmux -L ${busy} kill-server ends it`);
  const claude = claudeBin();
  if ('error' in claude) return fail(claude.error);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sub-human-live-'));
  let served: Served | null = null;
  const clear = (): void => { served?.close(); remove(work); };
  for (const [s, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) process.once(s, () => { for (const f of [...undo, clear]) { try { f(); } catch { /* the rest still goes */ } } process.exit(code); });
  try {
    const versions: Version[] = [];
    for (const [label, ref] of [['now', a.plugin], ['old', a.against]] as const) {
      if (ref === null) continue;
      const v = take(label, ref, work);
      if ('error' in v) return fail(v.error);
      versions.push(v);
      say(`${label}: sub-human ${v.version} from ${ref}${v.commit === null ? '' : ` (${v.commit.slice(0, 8)})`}`);
    }
    if (versions.length === 2 && versions[0]?.hash === versions[1]?.hash) return fail('the two versions are the same plugin');
    const version = versionOf(claude.bin);
    const at = new Date().toISOString();
    const dir = path.join(a.out, at.replace(/[:.]/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    const mode = a.rehearse === null ? a.mode : 'default'; // a rehearsal's model has no safety check for auto mode to ask
    const purse = new Purse(a.rehearse === null ? a.maxUsd : null);
    const setup: Setup = { versions, scenarios: a.scenarios, bin: claude.bin, mode, via: a.via, watch: a.watch * 1000, rehearse: a.rehearse, keep: dir, purse, say };
    const hello = { judge: judgeHash(), claude: version, hashes: Object.fromEntries(versions.map(v => [v.label, v.hash])), rehearse: a.rehearse };

    if (a.command === 'join') {
      const box = dial(a.rest[0] ?? '');
      if ('error' in box) return fail(box.error);
      await box.put('hello', JSON.stringify(hello));
      say('joined; waiting for the host\'s runs');
      const answer = await waitFor(box, 'answer');
      if (answer !== 'ok') return fail(`the host's computer refused: ${answer.slice(0, 300)}`);
      const runs = await playAsGuest(setup, box, PATIENCE);
      say(`the round is done: ${runs} runs. The host's computer has the result; this side's records are in ${dir}`);
      return 0;
    }

    let guest = version;
    if (a.command === 'host' && a.listen) {
      const s = await serve(a.listen, a.key ?? undefined);
      if ('error' in s) return fail(s.error);
      served = s;
      say(`on the other computer, in its checkout of this commit:\n  npm run live -- join ${s.url} --plugin ${versions[0]?.commit ?? a.plugin}${versions[1] ? ` --against ${versions[1].commit ?? a.against ?? ''}` : ''}${a.rehearse === null ? '' : ` --rehearse ${a.rehearse}`}`);
      const other = parseJson(await waitFor(s.box, 'hello'));
      const why = differs(hello, other);
      await s.box.put('answer', why ?? 'ok');
      if (why !== null) { await sleep(3000); return fail(`the other computer's round doesn't match: ${why}`); }
      guest = text(field(other, 'claude'));
    }
    const plans = plan(versions.map(v => v.label), a.scenarios.map(s => s.name), a.runs);
    say(`${plans.length} ${plans.length === 1 ? 'run' : 'runs'}${purse.cap === null ? '' : `, up to $${purse.cap.toFixed(2)}`}${a.rehearse === null ? '' : ` (rehearsal: ${a.rehearse})`}`);
    const { runs, stopped } = await playRound(setup, plans, served?.box ?? null);
    const result: Result = {
      schema: 1, at, judge: hello.judge, judgeCommit: `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain', '--', 'scripts') ? ' with changes' : ''}`,
      rehearsal: a.rehearse, computers: served ? 2 : 1, claude: { host: version, guest }, mode, via: served ? a.via : null, watch: a.watch,
      versions: versions.map(({ dir: _, ...v }) => v), planned: plans.length, stopped, usd: purse.spent, runs,
      tally: tally(runs, a.scenarios.map(s => s.name), versions.map(v => v.label)),
    };
    fs.writeFileSync(path.join(dir, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'summary.md'), report(result));
    say(`\n${report(result)}\n${path.join(dir, 'result.json')}`);
    if (served) await sleep(3000); // the guest's computer reads that the round is done
    return stopped === null && runs.some(r => r.outcome !== 'void') ? 0 : 1;
  } catch (x) {
    if (x instanceof Void) return fail(x.message);
    throw x;
  } finally { clear(); }
}

/** Why two computers can't play one round: they'd judge or test different things. */
export function differs(mine: { judge: string, hashes: Record<string, string>, rehearse: string | null }, theirs: unknown): string | null {
  if (field(theirs, 'judge') !== mine.judge) return 'its scenarios or scoring differ; check out the same commit on both';
  if (field(theirs, 'rehearse') !== mine.rehearse) return 'one rehearses and the other doesn\'t';
  const h = field(theirs, 'hashes');
  const labels = [...new Set([...Object.keys(mine.hashes), ...Object.keys(h && typeof h === 'object' ? h : {})])];
  const bad = labels.find(l => field(h, l) !== mine.hashes[l]);
  return bad === undefined ? null : `its "${bad}" plugin isn't this one`;
}

async function waitFor(box: Mailbox, name: string): Promise<string> {
  for (const until = Date.now() + PATIENCE; Date.now() < until; await sleep(1000)) { const got = await box.get(name); if (got !== null) return got; }
  throw new Void('the other computer never turned up');
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
