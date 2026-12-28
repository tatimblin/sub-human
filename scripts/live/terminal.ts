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
  key(name: 'Enter' | 'Down' | 'Up' | 'Escape'): void;
  alive(): boolean;
  close(): void;
}
export interface Started { server: string, cwd: string, env: NodeJS.ProcessEnv, argv: readonly string[] }

export const hasTmux = (): boolean => spawnSync('tmux', ['-V']).status === 0;
/** Whether that server runs already: another round, or one that was killed. */
export const running = (server: string): boolean => spawnSync('tmux', ['-L', server, 'has-session']).status === 0;
/** One argument for a tmux command: a last `;` would end the command there. */
export const literal = (s: string): string => s.replace(/;$/, '\\;');

export function openTerminal(o: Started): Terminal {
  const tmux = (...args: string[]): { ok: boolean, out: string } => {
    const r = spawnSync('tmux', ['-L', o.server, '-f', '/dev/null', ...args], { encoding: 'utf8', env: o.env, timeout: 10_000 });
    return { ok: r.status === 0, out: r.stdout || r.stderr || r.error?.message || '' };
  };
  // the server starts with this env, so the session gets it; a dead pane stays, so its last words can be read
  const started = tmux('start-server', ';', 'set-option', '-g', 'remain-on-exit', 'on', ';',
    'new-session', '-d', '-s', 'live', '-x', '180', '-y', '50', '-c', o.cwd, '--', ...o.argv.map(literal));
  if (!started.ok) throw new Error(`tmux didn't start: ${started.out.trim()}`);
  return {
    screen: () => tmux('capture-pane', '-p', '-J', '-t', 'live').out.split('\n').map(l => l.trimEnd()).join('\n'),
    type: s => { tmux('send-keys', '-t', 'live', '-l', '--', literal(s)); },
    key: name => { tmux('send-keys', '-t', 'live', name); },
    alive: () => tmux('display-message', '-p', '-t', 'live', '#{pane_dead}').out.trim() === '0',
    close: () => { tmux('kill-server'); },
  };
}
