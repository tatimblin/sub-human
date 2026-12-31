/**
 * computer: one person's computer in a study: a small project, a sub-human home of its own, a terminal with Claude
 * Code, and a clipboard. The clipboard is the study's own: copies land in a file here and pastes come from it, and the
 * keys that would have Claude Code read the real one never reach it. Links, editors and notifications open nothing
 * (standins.ts). Everything it makes is in throwaway folders and goes when it closes. The installed sub-human, the
 * settings and the memory of whoever's computer this is are neither read nor written (--setting-sources project).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Side } from '../live/scenario.ts';
import { SHORT, Void, daemonsOf, openSession, remove, sleep, undo } from '../live/session.ts';
import type { Session } from '../live/session.ts';
import type { Line } from '../live/transcript.ts';
import { forgetFolders, memoryOf, scratchOf } from '../live/traces.ts';
import { PASTE, keysIn, outside, typable, withheld } from './person.ts';
import type { Act } from './person.ts';
import type { Files } from './projects.ts';
import { NOWHERE } from './recording.ts';
import { card, link, longCode, picture, selection, spot, stretch } from './screen.ts';
import { REPLACED, standins } from './standins.ts';
import type { Standins } from './standins.ts';

export const LOOKS = ['classic', 'fullscreen'] as const;
export type Look = (typeof LOOKS)[number];
export interface Settings {
  bin: string; model: string; mode: string; plugin: string; profile?: string; via: string;
  columns: number; rows: number;
  /** How Claude Code draws: in place, as it scrolls by (classic), or over the whole terminal, where it takes the mouse (fullscreen). */
  look: Look;
  /** A rehearsal's scripted model. */
  scripted?: string;
}
export interface Made { slot: string, side: Side, git: string | null, files: Files, home: string, installs: boolean, keep: string, guard(): void }

/** What a participant's Claude may not do on someone's own computer: go online, install, or read outside its project. */
const DENY = ['WebFetch', 'WebSearch', 'Read(~/**)', 'Edit(~/**)',
  ...['curl', 'wget', 'ssh', 'scp', 'git push', 'npm', 'npx', 'brew', 'sudo', 'claude', 'security', 'tmux', 'crontab', 'launchctl', ...REPLACED].map(c => `Bash(${c}:*)`)];
/** No connectors, no editor, nothing published or scheduled, and no list of this person's other sessions (the left arrow). */
const ALONE = { ENABLE_CLAUDEAI_MCP_SERVERS: 'false', CLAUDE_CODE_AUTO_CONNECT_IDE: 'false', CLAUDE_CODE_DISABLE_ARTIFACT: '1', CLAUDE_CODE_DISABLE_CRON: '1',
  CLAUDE_CODE_DISABLE_AGENT_VIEW: '1', CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1' };
export const root = (): string => path.join(SHORT, `work-${process.getuid?.() ?? 0}`);

function folder(dir: string): string {
  const parent = root();
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const s = fs.lstatSync(parent);
  if (!s.isDirectory() || (process.getuid && s.uid !== process.getuid())) throw new Void(`${parent} isn't this user's folder`);
  remove(dir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return fs.realpathSync(dir);
}

/**
 * Take these places at work, whose folders and terminals have fixed names, for one study at a time. What a killed one
 * left running is ended first; null when another is at work there.
 */
export function claim(slots: readonly string[]): (() => void) | null {
  const file = path.join(root(), `at-work-${slots[0] ?? ''}`);
  fs.mkdirSync(root(), { recursive: true, mode: 0o700 });
  const pid = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0;
  if (pid > 1 && pid !== process.pid) { try { process.kill(pid, 0); return null; } catch { /* it is gone */ } }
  fs.writeFileSync(file, String(process.pid));
  for (const slot of slots) for (const side of ['host', 'guest']) spawnSync('tmux', ['-L', `study-${slot}-${side}`, 'kill-server'], { stdio: 'ignore' });
  return () => { fs.rmSync(file, { force: true }); };
}

/**
 * Take what Claude Code remembers of the study's folders out of ~/.claude.json: whether they are trusted, and what the
 * last session there cost. False when it couldn't be, since another session kept the file busy.
 */
export const forget = (profile?: string): boolean => {
  const at = memoryOf(profile ?? process.env.CLAUDE_CONFIG_DIR);
  let parent = root();
  try { parent = fs.realpathSync(parent); } catch { /* nothing was played here */ }
  return forgetFolders(at, parent) && forgetFolders(at, root());
};

/** Set once something that isn't the study's own reached a session, which ends the whole study. */
export const breach: { why: string | null } = { why: null };

export class Computer {
  readonly side: Side;
  /** Lines sub-human drew and turns Claude took in the sessions that are over. */
  private past: { lines: Line[], turns: number, tokens: number, usd: number } = { lines: [], turns: 0, tokens: 0, usd: 0 };
  private session: Session | null = null;
  private opened = 0;
  private copied = '';
  private seen = { file: '', buffer: '' };
  private asleep: number[] = [];
  private readonly cwd: string;
  private readonly tools: string;
  private readonly standins: Standins;
  private readonly o: Settings;
  private readonly m: Made;

  constructor(o: Settings, m: Made) {
    this.o = o; this.m = m; this.side = m.side;
    // always the same few folders, so Claude Code asks about each once ever, not once a session
    this.cwd = folder(path.join(root(), `${m.slot}-${m.side}`));
    this.tools = fs.mkdtempSync(path.join(SHORT, 'shl-t-'));
    for (const [f, body] of Object.entries(m.files)) fs.writeFileSync(path.join(this.cwd, f), body);
    const git = (...args: string[]): void => { spawnSync('git', args, { cwd: this.cwd, stdio: 'ignore' }); };
    git('init', '-q', '-b', 'main');
    fs.appendFileSync(path.join(this.cwd, '.git', 'info', 'exclude'), '.claude/\n');
    git('add', '-A');
    git('-c', 'user.name=Shop', '-c', 'user.email=shop@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Start');
    // an empty name is git's way to have none here, whatever this computer's own config says
    for (const [k, v] of [['user.name', m.git ?? ''], ['user.email', m.git === null ? '' : `${m.git.split(' ')[0]?.toLowerCase() ?? 'x'}@example.invalid`], ['commit.gpgsign', 'false']] as const) git('config', k, v);
    this.standins = standins(this.tools);
    // out of tmux's sight, Claude Code draws and copies as it does in a plain terminal, which it doesn't know by name
    // and so sends no notifications through
    fs.writeFileSync(path.join(this.tools, 'start'), `#!/bin/sh\nunset TMUX TMUX_PANE TERM_PROGRAM TERM_PROGRAM_VERSION LC_TERMINAL LC_TERMINAL_VERSION ITERM_SESSION_ID KITTY_WINDOW_ID __CFBundleIdentifier\nexec '${o.bin}' "$@"\n`, { mode: 0o755 });
    undo.add(this.clear);
  }

  get server(): string { return `study-${this.m.slot}-${this.side}`; }
  get look(): Look { return this.o.look; }
  get running(): boolean { return this.session?.terminal.alive() ?? false; }
  get live(): Session { if (!this.session) throw new Void(`no Claude Code is open on the ${this.side}`); return this.session; }

  async open(): Promise<void> {
    const o = this.o, own = this.m.installs;
    this.opened++;
    this.seen = { file: this.seen.file, buffer: '' };
    this.session = await openSession({
      side: this.side, bin: path.join(this.tools, 'start'), plugin: own ? null : o.plugin, home: this.m.home, mode: o.mode, guard: this.m.guard,
      server: this.server, cwd: this.cwd, columns: o.columns, rows: o.rows,
      args: ['--no-chrome', '--model', o.model, '--setting-sources', own ? 'user,project' : 'project'],
      // a plan written in plan mode stays in the throwaway project, not among this person's own
      settings: { plansDirectory: '.claude/plans', tui: o.look === 'fullscreen' ? 'fullscreen' : 'default', permissions: { deny: DENY }, ...(own && { enabledPlugins: {} }),
        ...(process.platform === 'darwin' && { sandbox: { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false } }) },
      env: { ...this.standins.env, ...ALONE, ...(o.via !== 'iroh' && { SUB_HUMAN_INVITE: o.via }) },
      ...(o.profile !== undefined && { profile: o.profile }), ...(o.scripted !== undefined && { model: o.scripted }),
    });
  }

  screen(): string {
    return this.running ? this.live.screen() : `(Claude Code is closed. The terminal shows an empty shell prompt in ${path.basename(this.cwd)}.)`;
  }

  /** What sub-human drew and Claude did so far, over every session of this side. */
  facts(): { lines: Line[], turns: number, tokens: number, usd: number } {
    const f = this.session?.facts(), p = this.past;
    if (!f) return p;
    return { lines: [...p.lines, ...f.lines], turns: p.turns + f.turns.length, tokens: p.tokens + f.tokens.total, usd: p.usd + (this.session?.usd() ?? 0) };
  }

  /** Close the session, keep its record, and add what it did to the past. */
  async end(): Promise<void> {
    const s = this.session;
    if (!s) return;
    this.wake();
    this.past = this.facts();
    this.session = null;
    await s.close(path.join(this.m.keep, `${this.side}-${this.opened}.jsonl`));
  }

  get clipboard(): string {
    const file = this.standins.copied(), buffer = this.running ? this.live.terminal.buffer() : this.seen.buffer;
    if (file !== this.seen.file) this.copied = file;
    else if (buffer !== this.seen.buffer && buffer !== '') this.copied = buffer;
    this.seen = { file, buffer };
    return this.copied;
  }
  set clipboard(s: string) { this.copied = s; }
  /** The stand-ins that were called, but for copies. */
  get called(): string[] { return this.standins.called(); }

  /** Paste the study's own clipboard, as the terminal or Claude Code would the real one; never an empty paste, which has Claude Code look there itself. */
  private async paste(s: string): Promise<string> {
    if (s === '') return `${NOWHERE}: nothing was copied yet`;
    if (outside(s)) return `${NOWHERE}: that isn't available on this computer`;
    this.live.terminal.paste(s);
    await sleep(800);
    return '';
  }

  /** A study has no pictures, so one at the prompt came off the real clipboard: end here, before anything is sent. */
  private guarded(): void {
    if (!picture(this.live.screen())) return;
    breach.why = 'a picture that isn\'t the study\'s was at the prompt; the session was ended before anything was sent';
    this.live.terminal.close();
    throw new Void(breach.why);
  }

  /** Do what the person decided; what came of it when nothing on the screen would say so. */
  async perform(a: Act): Promise<string> {
    if (this.running) this.guarded();
    const came = await this.act(a);
    if (this.running) this.guarded();
    return came;
  }

  private async act(a: Act): Promise<string> {
    if (a.does === 'open_claude') {
      if (this.running) return `${NOWHERE}: Claude Code is still open`;
      await this.end();
      await this.open();
      return '';
    }
    if (!this.running) return `${NOWHERE}: Claude Code is closed`;
    const t = this.live.terminal;
    if (a.does === 'press') {
      const keys = keysIn(a.what);
      if (!keys) return `${NOWHERE}: no such key`;
      if (keys.some(withheld)) return `${NOWHERE}: that key does nothing on this computer`;
      for (const k of keys) {
        if (k === PASTE) { const came = await this.paste(this.clipboard); if (came !== '') return came; continue; }
        if (k === 'Enter') {
          this.guarded();
          const s = t.screen(), picked = card(s) || /enter to select/i.test(s) ? s.split('\n').findLast(l => /^\s*❯\s*\S/.test(l)) : undefined;
          if (picked !== undefined && link(picked)) return `${NOWHERE}: web pages don't open on this computer`;
        }
        t.key(k);
        await sleep(250);
      }
      return '';
    }
    if (a.does === 'click') {
      const at = spot(t.screen(), a.what);
      if (!at) return `${NOWHERE}: those words aren't on the screen`;
      if (link((t.screen().split('\n')[at.row - 1] ?? '').split(/\s+/).find(w => w.includes('://') && w.toLowerCase().includes(a.what.trim().toLowerCase())) ?? a.what)) return `${NOWHERE}: web pages don't open on this computer`;
      return t.click(at.row, at.column + 1) ? '' : `${NOWHERE}: this terminal takes no clicks`;
    }
    if (a.does === 'copy') {
      const screen = t.screen(), s = stretch(screen, a.what, a.until);
      if (!s) return `${NOWHERE}: those words aren't on the screen`;
      const before = this.clipboard;
      if (t.drag(s.start, s.end)) { await sleep(1200); return this.clipboard === before ? `${NOWHERE}: nothing was copied` : ''; }
      this.clipboard = selection(screen, s);
      return '';
    }
    if (a.does !== 'type') return '';
    if (longCode(a.what) !== null) return `${NOWHERE}: that is too long to type by hand; copy it and use {paste}`;
    if (!this.m.installs && /^\/plugin\b/.test(a.what.replaceAll('{paste}', this.clipboard).trim())) return `${NOWHERE}: Claude Code says sub-human is installed already`;
    if (!typable(a.what.replaceAll('{paste}', this.clipboard), this.m.installs)) return `${NOWHERE}: that isn't available on this computer`;
    if (a.what.includes('{paste}')) {
      const came = this.clipboard === '' ? `${NOWHERE}: nothing was copied yet` : await this.paste(a.what.replaceAll('{paste}', this.clipboard));
      if (came === '') { this.guarded(); t.key('Enter'); }
      return came;
    }
    await this.live.type(a.what);
    return '';
  }

  /** The computer goes to sleep: its Claude Code and its sub-human stop where they are, until wake(). */
  sleep(): void {
    const ps = spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout || '';
    const pid = this.running ? this.live.terminal.pid() : null;
    this.asleep = [...daemonsOf(ps, this.m.home), ...(pid === null ? [] : [pid])];
    this.signal('SIGSTOP');
  }
  wake(): void { this.signal('SIGCONT'); this.asleep = []; }
  private signal(s: 'SIGSTOP' | 'SIGCONT'): void { for (const p of this.asleep) { try { process.kill(p, s); } catch { /* it quit meanwhile */ } } }

  readonly clear = (): void => {
    undo.delete(this.clear);
    this.wake();
    remove(this.tools);
    remove(this.cwd);
    remove(scratchOf(this.cwd));
  };
}
