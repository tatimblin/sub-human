/**
 * session: one real, interactive Claude Code session with the plugin under test, driven as a person drives it: keys in
 * a terminal. What happened is read from Claude Code's own record of the session, the screen only where the record has
 * nothing (the folder question, the Let in card).
 *
 * It runs on the person's own Claude Code config, which holds the sign-in. No settings file is written: the installed
 * sub-human is off, and the cost is read, through --settings for this session alone. Claude Code itself notes in
 * ~/.claude.json that the throwaway folder is trusted; the folder is the same each time, so that is one note a side.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseJson, readText } from '../lib/io.ts';
import { NAMES } from './scenario.ts';
import type { Side } from './scenario.ts';
import { openTerminal } from './terminal.ts';
import type { Terminal } from './terminal.ts';
import { forgetPrompts } from './traces.ts';
import { facts, field, rows } from './transcript.ts';
import type { Facts } from './transcript.ts';

/** The harness's fault, or nobody's: no sign-in, a cap, a lost computer. The run says nothing about the plugin. */
export class Void extends Error {}
/** The plugin's: it was asked for something it does, and didn't do it. */
export class Failed extends Error {}

/** What to undo if the script is stopped with Ctrl-C, which skips every finally: each session's and home's own cleanup. */
export const undo = new Set<() => void>();

/** Remove a folder this script made; a process that is just quitting may still write in it, so it tries for a while. */
export const remove = (dir: string): void => { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); };

export const sleep = (ms: number): Promise<void> => new Promise(done => { setTimeout(done, ms); });

export interface Session {
  type(text: string): Promise<void>;
  key(name: string): void;
  screen(): string;
  /** The terminal itself, for a study's person, who may paste, click and scroll. */
  readonly terminal: Terminal;
  facts(since?: number): Facts;
  /** What Claude Code reckons the session cost so far, in USD; null until it says. */
  usd(): number | null;
  /** Quit, keep the record in `keep` and the last screen beside it, and remove what the session left in the config. */
  close(keep: string | null): Promise<void>;
}
export interface Opened {
  side: Side; bin: string; home: string; mode: string;
  /** The plugin's folder; null when the person is to install it. */
  plugin: string | null;
  /** For a study: a server of its own, the project it works in, more arguments, settings and environment, and a size. */
  server?: string; cwd?: string; args?: readonly string[]; settings?: object; env?: NodeJS.ProcessEnv; columns?: number; rows?: number;
  /** Another Claude Code config than the person's own, signed in already. */
  profile?: string;
  /** For a rehearsal: the scripted model's address. */
  model?: string;
  /** Called while waiting, so a cap stops the run; it throws. */
  guard(): void;
}

/** Where throwaway folders go: /tmp, not TMPDIR, which can be long (a socket's whole path may be about 100 characters). */
export const SHORT = '/tmp';
/** The folder a side's sessions work in: always the same one, so Claude Code asks about it once. */
export const workDir = (side: Side): string => path.join(SHORT, `sub-human-live-${process.getuid?.() ?? 0}`, side);

function project(side: Side): string {
  const dir = workDir(side), parent = path.dirname(dir);
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const s = fs.lstatSync(parent);
  if (!s.isDirectory() || (process.getuid && s.uid !== process.getuid())) throw new Void(`${parent} isn't this user's folder`);
  remove(dir);
  fs.mkdirSync(dir, { mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'README.md'), '# A throwaway project for sub-human\'s live tests\n');
  const git = (...args: string[]): void => { spawnSync('git', args, { cwd: dir, stdio: 'ignore' }); };
  git('init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', NAMES[side]], ['user.email', `${NAMES[side]}@sub-human.invalid`], ['commit.gpgsign', 'false']] as const) git('config', k, v);
  git('add', '-A');
  git('commit', '-qm', 'start');
  return fs.realpathSync(dir);
}

/** The parent's env without the marks of a Claude Code session around it, and without any of sub-human's own knobs. */
export function sessionEnv(parent: NodeJS.ProcessEnv, home: string, rehearsal: { model: string, config: string } | null): NodeJS.ProcessEnv {
  const drop = rehearsal ? /^(?:CLAUDECODE$|CLAUDE_|ANTHROPIC_|SUB_HUMAN_|TMUX)/ : /^(?:CLAUDECODE$|CLAUDE_CODE_|SUB_HUMAN_|TMUX)/;
  return {
    ...Object.fromEntries(Object.entries(parent).filter(([k]) => !drop.test(k))),
    TERM: 'xterm-256color', SUB_HUMAN_HOME: home, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1',
    ...(rehearsal && { CLAUDE_CONFIG_DIR: rehearsal.config, ANTHROPIC_BASE_URL: rehearsal.model, ANTHROPIC_AUTH_TOKEN: 'rehearsal',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }),
  };
}

/** What a starting session shows: the folder question (and whether Yes is the one picked), its prompt, or neither yet. */
export function starting(screen: string): 'trust-no' | 'trust-yes' | 'ready' | 'wait' {
  const yes = screen.split('\n').find(l => /Yes, I trust this folder/.test(l));
  if (yes !== undefined) return /❯/.test(yes) ? 'trust-yes' : 'trust-no';
  // the prompt box: a line that begins with the prompt mark, between two rules
  return /^─{20,}.*\n❯(?:\s.*)?\n─{20,}/m.test(screen) ? 'ready' : 'wait';
}

const last = (screen: string, n = 12): string => screen.split('\n').filter(l => l.trim() !== '').slice(-n).join('\n');

export async function openSession(o: Opened): Promise<Session> {
  const cwd = o.cwd ?? project(o.side), id = randomUUID();
  const own = fs.mkdtempSync(path.join(SHORT, 'shl-s-')); // this session's cost file, and a rehearsal's config
  const cost = path.join(own, 'cost.json');
  const config = o.model === undefined ? o.profile ?? process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude') : path.join(own, 'config');
  if (o.model !== undefined) {
    fs.mkdirSync(config);
    fs.writeFileSync(path.join(config, '.claude.json'), '{"hasCompletedOnboarding":true,"theme":"dark"}\n');
  }
  const settings = {
    enabledPlugins: { 'sub-human@sub-human': false },
    // Claude Code hands its status line command the session's cost as JSON; nothing is printed, so nothing is drawn
    statusLine: { type: 'command', command: `cat > ${cost}.new && mv ${cost}.new ${cost}` },
    ...o.settings,
  };
  const env = { ...sessionEnv(process.env, o.home, o.model === undefined ? null : { model: o.model, config }),
    ...(o.profile !== undefined && o.model === undefined && { CLAUDE_CONFIG_DIR: o.profile }), ...o.env };
  const argv = [o.bin, ...(o.plugin === null ? [] : ['--plugin-dir', o.plugin]), '--session-id', id, '--strict-mcp-config', '--settings', JSON.stringify(settings),
    '--permission-mode', o.mode, ...(o.model === undefined ? [] : ['--allowedTools', 'SendMessage,mcp__sub-human__share']), ...o.args ?? []];
  let t: Terminal;
  try { t = openTerminal({ server: o.server ?? serverOf(o.side), cwd, env, argv, ...(o.columns !== undefined && { columns: o.columns }), ...(o.rows !== undefined && { rows: o.rows }) }); } catch (x) { throw new Void(x instanceof Error ? x.message : String(x)); }

  const projects = path.join(config, 'projects');
  let record: string | null = null;
  const find = (): string | null => {
    record ??= (fs.existsSync(projects) ? fs.readdirSync(projects) : []).map(d => path.join(projects, d, `${id}.jsonl`)).find(f => fs.existsSync(f)) ?? null;
    return record;
  };
  const read = (since?: number): Facts => facts(rows(readText(find() ?? '') ?? ''), since);
  const usd = (): number | null => { const n = field(field(jsonIn(cost), 'cost'), 'total_cost_usd'); return typeof n === 'number' ? n : null; };
  let kept: string | null = null;
  const clear = (): void => {
    undo.delete(clear);
    const cut = t.alive();
    t.close();
    if (cut) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000); // stopped midway, it still writes for a moment
    const file = find();
    if (file !== null) {
      if (kept !== null) fs.copyFileSync(file, kept);
      fs.rmSync(file, { force: true });
      remove(file.replace(/\.jsonl$/, ''));
      try { fs.rmdirSync(path.dirname(file)); } catch { /* another session's record is in it */ }
    }
    if (o.model === undefined) forgetPrompts(config, id);
    for (const d of ['tasks', 'session-env', 'file-history']) remove(path.join(config, d, id));
    remove(own);
  };
  undo.add(clear);
  const close = async (keep: string | null): Promise<void> => {
    kept = keep;
    if (keep !== null) fs.writeFileSync(keep.replace(/\.jsonl$/, '.screen.txt'), t.screen());
    if (t.alive()) { t.key('Escape'); t.type('/exit'); await sleep(500); t.key('Enter'); }
    for (let n = 0; n < 20 && t.alive(); n++) await sleep(250);
    clear();
  };

  try {
    const until = Date.now() + 90_000;
    for (let at = starting(t.screen()); at !== 'ready'; at = starting(t.screen())) {
      if (!t.alive()) throw new Void(`Claude Code quit as it started on the ${o.side}:\n${last(t.screen())}`);
      if (Date.now() > until) throw new Void(`Claude Code never reached its prompt on the ${o.side}. Its screen:\n${last(t.screen())}`);
      if (at === 'trust-no') t.key('Down');
      if (at === 'trust-yes') t.key('Enter');
      await sleep(700);
    }
    await sleep(1500); // the module starts with the prompt already up; /room needs it pinged
  } catch (x) { await close(null); throw x; }

  return {
    key: name => { t.key(name); },
    screen: () => t.screen(),
    terminal: t,
    facts: read, usd, close,
    type: async s => {
      o.guard();
      if (!t.alive()) throw new Void(`Claude Code quit on the ${o.side}:\n${last(t.screen())}`);
      t.type(s);
      await sleep(800); // typed and entered at once reads as a paste, and Enter as a new line
      t.key('Enter');
    },
  };
}

/** The tmux server a side's session runs on. */
export const serverOf = (side: Side): string => `sub-human-live-${side}`;
const jsonIn = (file: string): unknown => { try { return parseJson(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/**
 * Stop the plugin's own background process for a throwaway home: only a process whose command names that home, a
 * folder made for this run alone. It would quit by itself two minutes after its last session.
 */
export function stopDaemon(home: string): void {
  const ps = spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout || '';
  for (const pid of daemonsOf(ps, home)) { try { process.kill(pid); } catch { /* it quit meanwhile */ } }
}
export const daemonsOf = (ps: string, home: string): number[] => ps.split('\n')
  .filter(l => l.includes('daemon') && l.split(/\s+/).includes(home)).map(l => Number(/^\s*(\d+)/.exec(l)?.[1])).filter(n => n > 1);
