#!/usr/bin/env node
/**
 * study: user research on sub-human, again and again (docs/TESTING.md §9). In each experiment two people, each played
 * by a Claude that knows only their own part, try to do something with the real plugin in real Claude Code sessions.
 * Everything is recorded; what they had to do is counted, and researchers read the recordings for what got in the way.
 *
 *   node scripts/study.ts check DIR --plugin REF               try this computer first: a rehearsal, free, that ends with
 *                                                              what isn't as it must be
 *   node scripts/study.ts practice DIR --model MODEL --plugin REF   check, then four experiments and their readings, all
 *                                                              under one cap; it stops where a check fails
 *   node scripts/study.ts full DIR --model MODEL --plugin REF   check, then --sessions experiments (50) in batches: every
 *                                                              situation once, then sessions chosen from what was found,
 *                                                              and both again; read and sorted after each, under one cap
 *                                                              for all of it. Stopped, the same command goes on from there
 *   node scripts/study.ts run DIR --model MODEL --plugin REF      play experiments, both people on this computer
 *   node scripts/study.ts host DIR --listen ADDRESS[:PORT] ...    one person on each of two computers: host prints the
 *   node scripts/study.ts join DIR URL ...                        join; both take the same options as run
 *   node scripts/study.ts read DIR --model MODEL                  two researchers read each recording not read yet
 *   node scripts/study.ts sum DIR --model MODEL                   sort what they found into DIR/report.md
 *   node scripts/study.ts list                                    the situations and the people
 *
 *   DIR             the study's folder: running again adds to it; an experiment already there is not played twice,
 *                   unless it broke
 *   --model MODEL   every Claude in the study: both people, both their Claudes, and the researchers
 *   --plugin REF    a commit, branch or tag of this repo, or a folder with a checkout
 *   --sessions N    how many experiments the study is to have, by the usual order (16)
 *   --batch FILE    or these: a JSON list of {situation, host, guest, mode?, columns?, look?, goals?,
 *                   question?}
 *   --only A,B      only these situations; planning stands for the six where two people make one plan
 *   --at-once N     experiments side by side (2)
 *   --max-usd N     stop when this run's sessions have cost this much by Claude Code's own estimate (10)
 *   --mode MODE     the permission mode people's sessions start in (auto)
 *   --via WAY       how invites connect: iroh, public, tailnet or ssh (iroh)
 *   --profile DIR   a Claude Code config of the study's own, signed in once; situations that install need it
 *   --key KEY       two computers: the mailbox's key, instead of a random one
 *   --rehearse      the real Claude Code and plugin with scripted people and a scripted model: free, no sign-in
 *
 * It uses your own Claude plan. The Claude Code is the pinned one (scripts/lib/claude-bin.ts), or SUB_HUMAN_CLAUDE_BIN.
 * Needs tmux. Your settings, your memory, your clipboard and an installed sub-human are left alone, and what Claude
 * Code remembers of the study's own sessions and folders is taken out again.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { REPO } from './lib/paths.ts';
import { jsonl, parseJson, readJson, readText } from './lib/io.ts';
import { claudeBin, versionOf } from './lib/claude-bin.ts';
import { dial, memory, parseListen, serve } from './live/mailbox.ts';
import type { Mailbox } from './live/mailbox.ts';
import { hashOf, take } from './live/plugin.ts';
import type { Version } from './live/plugin.ts';
import { scripted } from './live/rehearsal.ts';
import { freshHome } from './live/half.ts';
import { Void, remove, sleep, undo } from './live/session.ts';
import { hasTmux } from './live/terminal.ts';
import { field, list, text } from './live/transcript.ts';
import { playBoth, playSide } from './study/experiment.ts';
import type { Experiment, Playing } from './study/experiment.ts';
import { PEOPLE, isWho } from './study/people.ts';
import type { Who } from './study/people.ts';
import { LOOKS, breach, claim, forget } from './study/computer.ts';
import { clipboardWrites, leftovers, played, waysOut } from './study/check.ts';
import { parseHalf, script } from './study/recording.ts';
import type { Half } from './study/recording.ts';
import { reply, rules } from './study/rehearsal.ts';
import { report, resultOf } from './study/report.ts';
import type { Result, Read } from './study/report.ts';
import { plan as choose, read, sort } from './study/researcher.ts';
import { PLANNING, PLAN_LOOK, SITUATIONS, isSituation, situation } from './study/situations.ts';
import type { SituationName } from './study/situations.ts';

/** The usual order: what everyone meets first comes first. */
const ORDER: readonly SituationName[] = ['first-invite', 'cold-invite', 'same-computer', 'first-question', 'cut-link', 'install', 'side-by-side', 'expired-invite',
  'two-questions', 'come-back', 'busy-host', 'whats-happening', 'second-room', 'host-sleeps', 'no-name', 'share-plan', ...PLANNING, 'wrap-up'];
const PAIRS: readonly (readonly [Who, Who])[] = [['ann', 'bob'], ['dev', 'cleo'], ['eli', 'fay'], ['bob', 'dev'], ['cleo', 'eli'], ['fay', 'ann']];

/**
 * The first `n` experiments: every situation in turn, each time played by another pair, on a terminal of another width
 * and with Claude Code drawing the other way, since a link or a button behaves differently in each.
 */
export function usual(n: number, may: (s: SituationName) => boolean): Experiment[] {
  const order = ORDER.filter(may);
  return Array.from({ length: order.length ? n : 0 }, (_, i): Experiment => {
    const turn = Math.floor(i / order.length), at = i % order.length;
    const [host, guest] = PAIRS[(turn + at) % PAIRS.length] ?? ['ann', 'bob'];
    return { id: i + 1, situation: order[at] ?? 'first-invite', host, guest, look: LOOKS[(turn + at) % 2] ?? 'classic', columns: [110, 80, 160][(turn + at) % 3] ?? 110 };
  });
}

/** The experiments a batch file lists, numbered on from `from`, or what is wrong with it. */
export function parseBatch(raw: unknown, from: number): Experiment[] | { error: string } {
  const out: Experiment[] = [];
  for (const [i, x] of list(raw).entries()) {
    const name = text(field(x, 'situation')), host = text(field(x, 'host')), guest = text(field(x, 'guest'));
    if (!isSituation(name)) return { error: `experiment ${i + 1} names no situation: ${name}` };
    if (!isWho(host) || !isWho(guest) || host === guest) return { error: `experiment ${i + 1} needs two different people, of ${Object.keys(PEOPLE).join(', ')}` };
    const mode = text(field(x, 'mode')), columns = field(x, 'columns'), question = text(field(x, 'question')), goals = field(x, 'goals');
    const own = field(x, 'id'), look = LOOKS.find(l => l === field(x, 'look'));
    const goal = { host: text(field(goals, 'host')), guest: text(field(goals, 'guest')) };
    out.push({ id: typeof own === 'number' && Number.isInteger(own) && own > 0 ? own : from + i, ...(look && { look }), situation: name, host, guest, ...(mode !== '' && { mode }), ...(typeof columns === 'number' && { columns }), ...(question !== '' && { question }),
      ...((goal.host !== '' || goal.guest !== '') && { goals: { ...(goal.host !== '' && { host: goal.host }), ...(goal.guest !== '' && { guest: goal.guest }) } }) });
  }
  return out.length ? out : { error: 'the batch file lists no experiment' };
}

/** The situations --only names; null for all of them, or the name nobody knows. */
export function onlyThese(s: string | undefined): readonly SituationName[] | null | { error: string } {
  if (s === undefined) return null;
  const names = s.split(',').flatMap((n): readonly string[] => (n === 'planning' ? PLANNING : [n])), wrong = names.find(n => !isSituation(n));
  return wrong === undefined ? names.filter(isSituation) : { error: `--only names no situation: ${wrong}` };
}

const ABOUT = Object.entries(SITUATIONS).map(([n, s]) => `${n}: ${s.about}`);
const say = (s: string): void => { process.stdout.write(`${s}\n`); };
const fail = (why: string, code = 1): number => { process.stderr.write(`study: ${why}\n`); return code; };
const folderOf = (dir: string, x: { id: number, situation: string }): string => path.join(dir, `${String(x.id).padStart(3, '0')}-${x.situation}`);
const json = (f: string): unknown => readJson(f) ?? null;
/** The folders of a study's experiments, in order. */
const folders = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(f => /^\d{3}-/.test(f)).sort().map(f => path.join(dir, f));
const studyHash = (): string => hashOf(path.join(REPO, 'scripts'), f => f === 'study.ts' || /^(?:study|live)\/(?!results\/).+\.ts$/.test(f));

/** The plugin's web page as someone who looks for it reads it: the repo's front page, then how to use it. */
function pageOf(v: Version): string {
  const front = v.commit === null ? '' : spawnSync('git', ['-C', REPO, 'show', `${v.commit}:README.md`], { encoding: 'utf8' }).stdout;
  const use = fs.readFileSync(path.join(v.dir, 'README.md'), 'utf8').split(/^## What is shared/m)[0] ?? '';
  return `${front.replace(/<picture>[^]*?<\/picture>|\[!\[[^\n]*\n/g, '').split(/^## More/m)[0] ?? ''}\n${use}`.trim();
}

/** What each part of a study cost, kept beside it, so a cap holds over every time it is started. */
const SPENT = 'spent.jsonl';
const spend = (dir: string, usd: number): void => { fs.appendFileSync(path.join(dir, SPENT), `${JSON.stringify({ usd })}\n`); };
const spentIn = (dir: string): number => jsonl(path.join(dir, SPENT)).reduce((n, x) => n + Number(field(x, 'usd') ?? 0), 0);

/** What the study has used, and its cap; experiments run side by side, so each brings its own meter. */
class Meter {
  private readonly parts = new Map<string, () => number>();
  readonly cap: number | null;
  constructor(cap: number | null) { this.cap = cap; }
  add(key: string, usd: () => number): void { this.parts.set(key, usd); }
  fix(key: string, usd: number): void { for (const k of this.parts.keys()) if (k.startsWith(`${key}.`)) this.parts.delete(k); this.parts.set(key, () => usd); }
  total(): number { return [...this.parts.values()].reduce((n, f) => n + f(), 0); }
  over(): boolean { return this.cap !== null && this.total() >= this.cap; }
  // one already running may finish: its last minutes are what the study is for
  guard = (): void => { if (this.cap !== null && this.total() >= this.cap * 1.25) throw new Void(`the study passed its cap of $${this.cap.toFixed(2)}`); };
}

/** Whether Ctrl-C and kill clean up already: a study in one go comes past here many times. */
let stoppable = false;
const o = { type: 'string' } as const;
async function main(argv: readonly string[]): Promise<number> {
  let got;
  try {
    got = parseArgs({ args: [...argv], allowPositionals: true, options: { model: o, plugin: o, sessions: o, batch: o, only: o, 'at-once': o, 'max-usd': o, mode: o, via: o, profile: o, listen: o, key: o, rehearse: { type: 'boolean' } } });
  } catch (x) { return fail(x instanceof Error ? x.message : String(x), 2); }
  const f = got.values, [command = '', at = '', url = ''] = got.positionals;
  if (command === 'list') {
    for (const [name, s] of Object.entries(SITUATIONS)) say(`${name}: ${s.about}`);
    for (const p of Object.values(PEOPLE)) say(`${p.name}: ${p.about}`);
    return 0;
  }
  if (!['check', 'practice', 'full', 'run', 'host', 'join', 'read', 'sum'].includes(command) || at === '') return fail('say what to do and in which folder: check, practice, full, run, host, join, read or sum, then DIR', 2);
  const whole = (s: string | undefined, d: number, max: number): number | null => { const n = s === undefined ? d : Number(s); return Number.isInteger(n) && n >= 1 && n <= max ? n : null; };
  const sessions = whole(f.sessions, command === 'full' ? 50 : 16, 500), atOnce = whole(f['at-once'], command === 'read' ? 4 : 2, 8);
  if (sessions === null) return fail('--sessions takes a whole number from 1 to 500', 2);
  if (atOnce === null) return fail('--at-once takes a whole number from 1 to 8', 2);
  const cap = f['max-usd'] === 'none' ? null : Number(f['max-usd'] ?? 10);
  if (cap !== null && !(cap > 0)) return fail('--max-usd takes an amount above 0, or none', 2);
  const rehearse = f.rehearse === true || command === 'check', model = f.model ?? (rehearse ? 'sonnet' : '');
  if (model === '') return fail('--model names the model for every Claude in the study', 2);
  const named = onlyThese(f.only);
  if (named !== null && 'error' in named) return fail(named.error, 2);
  if (command === 'practice') return practice(path.resolve(at), model, cap ?? 10, f);
  if (command === 'full') return full(path.resolve(at), model, f['max-usd'] === undefined ? 40 : cap ?? Infinity, sessions, named, f);
  const claude = claudeBin();
  if ('error' in claude) return fail(claude.error);
  const dir = path.resolve(at);
  fs.mkdirSync(dir, { recursive: true });
  const profile = f.profile === undefined ? undefined : path.resolve(f.profile);
  const asker = { bin: claude.bin, model, ...(profile !== undefined && { profile }) };
  const meter = new Meter(rehearse ? null : cap);

  if (command === 'read') {
    const jobs = folders(dir).flatMap(d => (['a', 'b'] as const).filter(r => fs.existsSync(path.join(d, 'result.json')) && field(json(path.join(d, 'result.json')), 'broke') === null && !fs.existsSync(path.join(d, `reading-${r}.json`))).map(r => ({ d, r })));
    say(`${jobs.length} readings to do`);
    let failed = 0;
    await pool(jobs, atOnce, async ({ d, r }) => {
      if (meter.over()) return;
      const x = json(path.join(d, 'result.json')), name = text(field(x, 'situation')), id = Number(field(x, 'id'));
      const about = [isSituation(name) ? situation(name).about : name, isSituation(name) && situation(name).plans === true ? PLAN_LOOK : '', text(field(x, 'question'))].filter(s => s !== '').join('\nLook especially at: ');
      const got_ = await read(asker, fs.readFileSync(path.join(d, 'script.txt'), 'utf8'), about, `${id}${r}`).catch((x: unknown) => { failed++; say(`${path.basename(d)} ${r}: not read, ${x instanceof Error ? x.message : String(x)}`); return null; });
      if (!got_) return;
      meter.fix(`${d}${r}`, got_.usd);
      spend(dir, got_.usd);
      fs.writeFileSync(path.join(d, `reading-${r}.json`), `${JSON.stringify({ ...got_.reading, usd: got_.usd }, null, 1)}\n`);
      say(`${path.basename(d)} ${r}: ${got_.reading.problems.length} problems, ${got_.reading.dropped} notes dropped; $${meter.total().toFixed(2)}`);
    });
    forget(profile);
    return failed ? fail(`${failed} readings failed; run read again for those`) : 0;
  }
  if (command === 'sum') {
    const results = folders(dir).flatMap(d => { const r = readJson<Result>(path.join(d, 'result.json')); return r ? [r] : []; });
    const reads: Read[] = folders(dir).flatMap(d => (['a', 'b'] as const).flatMap(r => { const x = readJson<Omit<Read, 'session'>>(path.join(d, `reading-${r}.json`)); return x ? [{ session: Number(path.basename(d).slice(0, 3)), ...x }] : []; }));
    const all = reads.flatMap(r => r.problems.map(p => ({ ...p, session: String(r.session) })));
    if (!all.length) return fail('no reading has found a problem yet; run read first');
    const sorted = await sort(asker, all, ABOUT);
    spend(dir, sorted.usd);
    forget(profile);
    fs.writeFileSync(path.join(dir, 'themes.json'), `${JSON.stringify(sorted, null, 1)}\n`);
    fs.writeFileSync(path.join(dir, 'report.md'), report(results, reads, sorted));
    say(path.join(dir, 'report.md'));
    return 0;
  }

  if (!hasTmux()) return fail('tmux isn\'t installed, and the sessions run in it');
  if (f.plugin === undefined) return fail('--plugin says which version to study: a commit, branch or tag, or a folder', 2);
  const release = claim(command === 'run' || command === 'check' ? ['1', '2', '3', '4', '5', '6', '7', '8'] : [command]);
  if (!release) return fail('another study is at work on this computer');
  undo.add(release);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sub-human-study-'));
  const clear = (): void => { remove(work); };
  undo.add(clear);
  if (!stoppable) { stoppable = true; for (const [s, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) process.once(s, () => { for (const u of [...undo]) { try { u(); } catch { /* the rest still goes */ } } process.exit(code); }); }
  const server = rehearse ? await scripted(reply) : null;
  let close = (): void => undefined;
  try {
    const v = take('now', f.plugin, work);
    if ('error' in v) return fail(v.error);
    const version = versionOf(claude.bin);
    say(`sub-human ${v.version} (${v.commit?.slice(0, 8) ?? 'a folder'}), Claude Code ${version ?? 'of some version'}, ${rehearse ? 'a rehearsal' : model}`);
    const only = command === 'check' ? ['first-invite'] : named;
    const may = (s: SituationName): boolean => (only === null || only.includes(s)) && (profile !== undefined || rehearse || situation(s).installs === undefined) && (command === 'run' || command === 'check' || (!situation(s).shared && !situation(s).alone));
    const last = Math.max(0, ...folders(dir).map(d => Number(path.basename(d).slice(0, 3))));
    const listed = f.batch === undefined ? usual(command === 'check' ? 1 : sessions, may) : parseBatch(json(f.batch), last + 1);
    if ('error' in listed) return fail(listed.error, 2);
    // the scripted people click and paste, which takes the mouse and a link in one piece
    const plan = rehearse ? listed.map((x): Experiment => ({ ...x, look: 'fullscreen', columns: 110 })) : listed;
    const todo = plan.filter(x => {
      const r = json(path.join(folderOf(dir, x), 'result.json'));
      return command === 'check' || r === null || field(r, 'broke') !== null; // one that broke is played again
    });
    const base = { bin: claude.bin, model, mode: rehearse ? 'default' : f.mode ?? 'auto', plugin: v.dir, via: f.via ?? 'iroh', columns: 110, rows: 40, look: rehearse ? 'fullscreen' as const : 'classic' as const, page: pageOf(v), skew: 0,
      guard: meter.guard, ...(profile !== undefined && { profile }), ...(server && { scripted: server.url }) };
    const playing = (x: Experiment, slot: string, apart: boolean): Playing => ({ ...base, slot, apart, out: folderOf(dir, x), meter: usd => { meter.add(`${x.id}.${Math.random()}`, usd); },
      ...(rehearse && { minds: { host: rules('host', situation(x.situation).installs !== 'host', situation(x.situation).alone === true, situation(x.situation).plans), guest: rules('guest', situation(x.situation).installs !== 'guest', false, situation(x.situation).plans) } }) });
    let broken = 0;
    const keep = (x: Experiment, halves: Half[], began: string): void => {
      const d = folderOf(dir, x), r = resultOf(x, halves, { at: began, plugin: v.version, hash: v.hash, study: studyHash(), claude: version ?? '', model: rehearse ? 'rehearsal' : model, computers: command === 'host' ? 2 : 1 });
      fs.writeFileSync(path.join(d, 'recording.json'), JSON.stringify(halves));
      fs.writeFileSync(path.join(d, 'script.txt'), script(halves));
      fs.writeFileSync(path.join(d, 'result.json'), `${JSON.stringify(r, null, 1)}\n`);
      meter.fix(String(x.id), r.usd);
      spend(dir, r.usd);
      broken = r.broke === null ? 0 : broken + 1;
      say(`${path.basename(d)}: ${r.broke !== null ? `BROKE, ${r.broke}` : r.sides.map(s => `${s.name} ${s.end} (${s.friction.steps} steps, ${s.friction.waited}s waiting)`).join(', ')}; ${Math.round(r.seconds / 60 * 10) / 10} min, $${r.usd.toFixed(2)}; $${meter.total().toFixed(2)} so far`);
    };
    const start = (x: Experiment): string => { remove(folderOf(dir, x)); fs.mkdirSync(folderOf(dir, x), { recursive: true }); return new Date().toISOString(); };
    const stop = (): boolean => meter.over() || breach.why !== null || broken >= 4;

    if (command === 'check') {
      const before = clipboardWrites(), [x] = todo;
      if (!x) return fail('there is nothing to rehearse');
      const wrong = [...await waysOut({ ...base, look: 'classic' }, dir), ...await waysOut(base, dir)];
      say(`the ways out of a session: ${wrong.length ? `${wrong.length} open` : 'shut'}`);
      const began = start(x), halves = await playBoth(playing(x, '1', false), x, memory());
      keep(x, halves, began);
      const r = readJson<Result>(path.join(folderOf(dir, x), 'result.json'));
      wrong.push(...(r ? played(r, halves, script(halves)) : ['the rehearsal left no result']), ...await leftovers('1'));
      const after = clipboardWrites();
      if (process.platform === 'darwin' && (before === null || after === null)) wrong.push('macOS didn\'t say whether the real clipboard was written');
      else if (before !== after) wrong.push('the real clipboard was written meanwhile; if you copied something yourself, run this again');
      for (const w of wrong) say(`NOT RIGHT: ${w}`);
      say(wrong.length ? 'the check failed; no real Claude was started' : 'the check passed');
      return wrong.length ? 1 : 0;
    }
    if (command === 'run') {
      say(`${todo.length} experiments to play, ${atOnce} at once${meter.cap === null ? '' : `, up to $${meter.cap.toFixed(2)}`}`);
      await pool(todo, atOnce, async (x, slot) => {
        if (stop()) return;
        const began = start(x);
        keep(x, await playBoth(playing(x, String(slot + 1), false), x, memory()), began);
      });
    } else {
      let box: Mailbox;
      const hello = { study: studyHash(), plugin: v.hash, rehearse };
      if (command === 'host') {
        const listen = f.listen === undefined ? { error: 'host needs --listen, this computer\'s own Tailscale address (tailscale ip -4)' } : parseListen(f.listen);
        if ('error' in listen) return fail(listen.error, 2);
        const s = await serve(listen, f.key);
        if ('error' in s) return fail(s.error);
        box = s.box; close = s.close;
        say(`on the other computer, in its checkout of this commit:\n  node scripts/study.ts join DIR ${s.url} --model ${model} --plugin ${v.commit ?? f.plugin}${rehearse ? ' --rehearse' : ''}`);
        await box.put('up', '1');
        const other = parseJson(await waitFor(box, 'hello', 1000, PATIENCE));
        await box.put('pong', String(Date.now()));
        const same = field(other, 'study') === hello.study && field(other, 'plugin') === hello.plugin && field(other, 'rehearse') === rehearse;
        await box.put('answer', same ? 'ok' : 'its study or its plugin differs; check out the same commit on both');
        if (!same) { await sleep(3000); return fail('the other computer has another study or plugin'); }
        for (const [i, x] of todo.entries()) {
          if (stop()) break;
          const began = start(x), h = freshHome();
          await box.put(`go.${i}`, JSON.stringify(x));
          let mine: Half;
          try { mine = await playSide(playing(x, command, true), x, 'host', box, h.home); } finally { h.clear(); }
          const theirs = parseHalf(parseJson(await gather(box, `half.${i}`)));
          keep(x, [mine, ...(theirs ? [theirs] : [])], began);
        }
        await box.put('finished', '1');
        await sleep(3000);
      } else {
        const d = dial(url);
        if ('error' in d) return fail(d.error, 2);
        box = d;
        say('waiting for the other computer');
        await waitFor(box, 'up', 5000, PATIENCE);
        const asked = Date.now();
        await box.put('hello', JSON.stringify(hello));
        const pong = Number(await waitFor(box, 'pong', 200)), skew = pong - (asked + Date.now()) / 2;
        const answer = await waitFor(box, 'answer');
        if (answer !== 'ok') return fail(answer);
        for (let i = 0; ; i++) {
          let go: string | null = null;
          while (go === null && await box.get('finished') === null) { go = await box.get(`go.${i}`); if (go === null) await sleep(1000); }
          if (go === null) break;
          const one = parseBatch([parseJson(go)], Number(field(parseJson(go), 'id')));
          if ('error' in one || !one[0]) return fail('the host\'s computer sent no experiment');
          const x = one[0], h = freshHome();
          start(x);
          try {
            const half = await playSide({ ...playing(x, command, true), skew }, x, 'guest', box, h.home);
            await scatter(box, `half.${i}`, JSON.stringify(half));
            say(`${x.id} ${x.situation}: my side ${half.broke === null ? half.end : `broke: ${half.broke}`}`);
          } finally { h.clear(); }
        }
      }
    }
    if (breach.why !== null) return fail(breach.why);
    if (broken >= 4) return fail('four experiments in a row broke; the last one\'s folder says why');
    say(meter.over() ? 'stopped at the cap' : 'all played');
    return 0;
  } catch (x) {
    if (x instanceof Void) return fail(x.message);
    throw x;
  } finally {
    close();
    server?.close();
    if (!rehearse && !forget(profile)) say('Claude Code\'s own notes on the study\'s folders are still in its .claude.json, which another session kept busy');
    undo.delete(clear);
    clear();
    undo.delete(release);
    release();
  }
}

/**
 * The first real sessions on a computer, in one go: the free check, then four experiments and both readings of each,
 * under one cap. It goes on only while everything before went right.
 */
async function practice(dir: string, model: string, cap: number, f: { plugin?: string | undefined, via?: string | undefined, mode?: string | undefined, profile?: string | undefined }): Promise<number> {
  if (f.plugin === undefined) return fail('--plugin says which version to study: a commit, branch or tag, or a folder', 2);
  const same = [...(f.via === undefined ? [] : ['--via', f.via]), ...(f.profile === undefined ? [] : ['--profile', f.profile])];
  if (!await checks(path.join(dir, 'check'), ['--plugin', f.plugin, ...same])) return 1;
  const plays = path.join(dir, 'sessions');
  // part of the cap is kept for the readings; an experiment under way may still finish past its own part
  const ran = await main(['run', plays, '--model', model, '--plugin', f.plugin, ...same, ...(f.mode === undefined ? [] : ['--mode', f.mode]),
    '--only', 'first-invite,same-computer,first-question,cut-link', '--sessions', '4', '--max-usd', String(cap * 0.7)]);
  if (ran !== 0) return ran;
  const used = folders(plays).reduce((n, d) => n + Number(field(json(path.join(d, 'result.json')), 'usd') ?? 0), 0);
  if (cap - used <= 0) return fail(`nothing of the cap is left for the readings: $${used.toFixed(2)} went to the sessions`);
  return main(['read', plays, '--model', model, '--max-usd', String(cap - used), ...(f.profile === undefined ? [] : ['--profile', f.profile])]);
}

/** The free check, three times at most: whoever sits at this computer may have copied something meanwhile. */
async function checks(dir: string, args: readonly string[]): Promise<boolean> {
  for (let n = 0; n < 3; n++) {
    if (await main(['check', dir, ...args]) === 0) return true;
    if (breach.why !== null) return false;
    await sleep(5000);
  }
  return false;
}

/**
 * How `n` experiments fall into batches. `all` plays every situation once: first to see them all, then, with other
 * people, widths and drawing, to tell what comes back from what was chance. `follow` is chosen from what was found.
 */
export function batches(n: number, situations: number): { kind: 'all' | 'follow', size: number }[] {
  const rest = n - 2 * situations;
  if (rest < 4) { const first = Math.min(situations, Math.ceil(n / 2)); return [{ kind: 'all', size: first }, ...(n > first ? [{ kind: 'follow' as const, size: n - first }] : [])]; }
  const early = Math.ceil(rest / 2);
  return [{ kind: 'all', size: situations }, { kind: 'follow', size: early }, { kind: 'all', size: situations }, { kind: 'follow', size: rest - early }];
}

/**
 * A whole study in one go, that can be stopped and started. Each batch is written down before it is played
 * (batch-N.json), and everything played, read and spent is in DIR, so the same command finds where it was.
 */
async function full(dir: string, model: string, cap: number, n: number, only: readonly SituationName[] | null, f: { plugin?: string | undefined, via?: string | undefined, mode?: string | undefined, profile?: string | undefined, 'at-once'?: string | undefined }): Promise<number> {
  if (f.plugin === undefined) return fail('--plugin says which version to study: a commit, branch or tag, or a folder', 2);
  fs.mkdirSync(dir, { recursive: true });
  const profile = f.profile === undefined ? [] : ['--profile', f.profile], via = f.via === undefined ? [] : ['--via', f.via];
  if (!await checks(path.join(dir, 'check'), ['--plugin', f.plugin, ...via, ...profile])) return 1;
  const left = (): number => cap - spentIn(dir);
  const money = (): string[] => ['--max-usd', cap === Infinity ? 'none' : String(Math.max(0.01, left()))];
  const may = (s: SituationName): boolean => (only === null || only.includes(s)) && (f.profile !== undefined || situation(s).installs === undefined);
  const kinds = usual(500, may), many = new Set(kinds.map(x => x.situation)).size;
  const fair = (): Result[] => folders(dir).flatMap(d => { const r = readJson<Result>(path.join(d, 'result.json')); return r?.broke === null ? [r] : []; });
  let from = 1, alls = 0;
  for (const [i, b] of batches(n, many).entries()) {
    const file = path.join(dir, `batch-${i + 1}.json`);
    // the spare ones come from further on in the usual order, so they repeat nothing
    const spare = kinds.slice((b.kind === 'all' ? alls : 2) * many);
    if (b.kind === 'all') alls++;
    if (!fs.existsSync(file)) {
      const wanted: Experiment[] = [];
      if (b.kind === 'follow' && left() > 0) {
        const sofar = readText(path.join(dir, 'report.md')) ?? '';
        const claude = claudeBin();
        if ('error' in claude) return fail(claude.error);
        try {
          const got = await choose({ bin: claude.bin, model, ...(f.profile !== undefined && { profile: path.resolve(f.profile) }) }, b.size, sofar, ABOUT.filter(a => { const s = a.split(':')[0] ?? ''; return isSituation(s) && may(s); }), Object.entries(PEOPLE).map(([k, p]) => `${k}: ${p.about}`));
          spend(dir, got.usd);
          // one the lead got wrong (nobody by that name, a situation that can't be played) gives its place to a spare one
          for (const w of got.wanted) { const x = parseBatch([w], 0); if (!('error' in x) && x[0] && may(x[0].situation)) wanted.push(x[0]); }
        } catch (x) { return fail(`the next sessions couldn't be chosen: ${x instanceof Error ? x.message : String(x)}. Run the same command again to go on`); }
      }
      const chosen = [...wanted, ...spare].slice(0, b.size).map((x, k): Experiment => ({ ...x, id: from + k }));
      fs.writeFileSync(file, `${JSON.stringify(chosen, null, 1)}\n`);
    }
    from += b.size;
    say(`batch ${i + 1}: ${b.size} ${b.kind === 'all' ? 'sessions, every situation once' : 'sessions chosen from what was found'}; $${spentIn(dir).toFixed(2)} used`);
    const ids = new Set(list(json(file)).map(x => Number(field(x, 'id'))));
    const missing = (): number => ids.size - fair().filter(r => ids.has(r.id)).length;
    for (let go = 0; go < 2 && missing() > 0; go++) {
      const code = await main(['run', dir, '--batch', file, '--model', model, '--plugin', f.plugin, ...via, ...profile, ...money(), ...(f.mode === undefined ? [] : ['--mode', f.mode]), ...(f['at-once'] === undefined ? [] : ['--at-once', f['at-once']])]);
      if (code !== 0) return fail(`batch ${i + 1} stopped with ${missing()} sessions to go. Run the same command again to go on`);
      if (left() <= 0) return fail(`the cap of $${cap.toFixed(2)} is used, with ${missing()} sessions of batch ${i + 1} to go. Run the same command with a higher --max-usd to go on`);
    }
    try {
      const reading = (): Promise<number> => main(['read', dir, '--model', model, ...profile, ...money()]);
      if (await reading() !== 0 && await reading() !== 0) return fail('Run the same command again to go on');
      if (await main(['sum', dir, '--model', model, ...profile]) !== 0) say('nothing to sort yet');
    } catch (x) { return fail(`the readings stopped: ${x instanceof Error ? x.message : String(x)}. Run the same command again to go on`); }
  }
  say(`${fair().length} fair sessions, $${spentIn(dir).toFixed(2)} used. ${path.join(dir, 'report.md')}`);
  return fair().length >= n ? 0 : fail(`${n - fair().length} sessions broke twice. Run the same command again to play them once more`);
}

/** A mailbox takes 256 KB at a time; a recording can be longer. */
const PART = 60_000;
async function scatter(box: Mailbox, name: string, s: string): Promise<void> {
  const n = Math.ceil(s.length / PART);
  for (let i = 0; i < n; i++) await box.put(`${name}.${i}`, s.slice(i * PART, (i + 1) * PART));
  await box.put(`${name}.n`, String(n));
}
async function gather(box: Mailbox, name: string): Promise<string> {
  const n = Number(await waitFor(box, `${name}.n`)), parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(await waitFor(box, `${name}.${i}`));
  return parts.join('');
}
/** The two computers are started by hand, one after the other. */
const PATIENCE = 6 * 3_600_000;
async function waitFor(box: Mailbox, name: string, every = 1000, ms = 30 * 60_000): Promise<string> {
  for (const until = Date.now() + ms; Date.now() < until; await sleep(every)) { const got = await box.get(name); if (got !== null) return got; }
  throw new Void('the other computer went silent');
}
async function pool<T>(jobs: readonly T[], n: number, run: (job: T, slot: number) => Promise<void>): Promise<void> {
  const left = [...jobs];
  await Promise.all(Array.from({ length: Math.min(n, left.length) }, async (_, slot) => {
    for (let job = left.shift(); job !== undefined; job = left.shift()) await run(job, slot);
  }));
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
