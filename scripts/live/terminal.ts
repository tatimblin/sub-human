/**
 * terminal: one real terminal for one interactive session, through tmux on a server of its own (`tmux -L NAME`, no
 * config file), so the person's own tmux sessions are never seen or touched.
 */
import { spawnSync } from 'node:child_process';

export interface Terminal {
  /** The screen as text, right-hand spaces cut. */
  screen(): string;
  /** Type text as keys, without Enter. */
  type(text: string): void;
  /** One key, by tmux's name for it. */
  key(name: string): void;
  /** Paste text, line ends and all, as a terminal hands a paste to a program that asked to be told of one. */
  paste(text: string): void;
  /** Press the mouse at a place on the screen; false when the program takes no mouse, so nothing happened. */
  click(row: number, column: number): boolean;
  /** Drag the mouse from one place to another, as marking text does; false as for a click. */
  drag(from: { row: number, column: number }, to: { row: number, column: number }): boolean;
  /** What a program in it copied last (OSC 52, or tmux's own buffer). */
  buffer(): string;
  /** The lines that scrolled off the top, the last `lines` of them. */
  above(lines: number): string;
  /** The program's process, while it runs. */
  pid(): number | null;
  alive(): boolean;
  close(): void;
}
export interface Started { server: string, cwd: string, env: NodeJS.ProcessEnv, argv: readonly string[], columns?: number, rows?: number }

export const hasTmux = (): boolean => spawnSync('tmux', ['-V']).status === 0;
/** Whether that server runs already: another round, or one that was killed. */
export const running = (server: string): boolean => spawnSync('tmux', ['-L', server, 'has-session']).status === 0;
/** One argument for a tmux command: a last `;` would end the command there. */
export const literal = (s: string): string => s.replace(/;$/, '\\;');

export function openTerminal(o: Started): Terminal {
  const run = (args: string[], input?: string): { ok: boolean, out: string } => {
    const r = spawnSync('tmux', ['-L', o.server, '-f', '/dev/null', ...args], { encoding: 'utf8', env: o.env, timeout: 10_000, ...(input !== undefined && { input }) });
    return { ok: r.status === 0, out: r.stdout || r.stderr || r.error?.message || '' };
  };
  const tmux = (...args: string[]): { ok: boolean, out: string } => run(args);
  // the server starts with this env, so the session gets it; a dead pane stays, so its last words can be read
  const started = tmux('start-server', ';', 'set-option', '-g', 'remain-on-exit', 'on', ';',
    'set-option', '-g', 'focus-events', 'on', ';', 'set-option', '-g', 'set-clipboard', 'on', ';',
    'new-session', '-d', '-s', 'live', '-x', String(o.columns ?? 180), '-y', String(o.rows ?? 50), '-c', o.cwd, '--', ...o.argv.map(literal));
  if (!started.ok) throw new Error(`tmux didn't start: ${started.out.trim()}`);
  const lines = (...range: string[]): string => tmux('capture-pane', '-p', '-J', '-t', 'live', ...range).out.split('\n').map(l => l.trimEnd()).join('\n');
  const shows = (what: string): string => tmux('display-message', '-p', '-t', 'live', what).out.trim();
  // what a terminal reports of a mouse (SGR mode), to a program that asked for it; rows and columns count from 1
  const mouse = (...did: [button: number, row: number, column: number, end: 'M' | 'm'][]): boolean => {
    if (shows('#{mouse_any_flag}') !== '1') return false;
    for (const [button, row, column, end] of did) tmux('send-keys', '-t', 'live', '-l', '--', `\x1b[<${button};${column};${row}${end}`);
    return true;
  };
  return {
    screen: () => lines(),
    above: n => lines('-S', `-${n}`, '-E', '-1'),
    paste: s => { run(['load-buffer', '-b', 'study', '-'], s); tmux('paste-buffer', '-p', '-d', '-b', 'study', '-t', 'live'); },
    click: (row, column) => mouse([0, row, column, 'M'], [0, row, column, 'm']),
    drag: (a, b) => mouse([0, a.row, a.column, 'M'], [32, a.row, a.column + 1, 'M'], [32, b.row, b.column, 'M'], [0, b.row, b.column, 'm']),
    buffer: () => { const r = tmux('show-buffer'); return r.ok ? r.out : ''; },
    pid: () => { const n = Number(shows('#{pane_pid}')); return n > 1 ? n : null; },
    type: s => { tmux('send-keys', '-t', 'live', '-l', '--', literal(s)); },
    key: name => { tmux('send-keys', '-t', 'live', name); },
    alive: () => shows('#{pane_dead}') === '0',
    close: () => { tmux('kill-server'); },
  };
}
