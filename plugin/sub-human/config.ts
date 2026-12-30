// The six knobs (ARCHITECTURE §10), read here and nowhere else, and the timings, which are constants: tests pass
// their own values in through parameters, never through the environment. A knob set to a value it can't take keeps
// its default, and `problems` says which, for doctor.
import type { Pathway } from './core/api.js';
import { DEFAULT_INVITE, PATHWAYS, either } from './core/api.js';
import { parsePort } from './core/host-rules.js';
import { homeDir } from './home.js';

/** The features SUB_HUMAN_CC_OFF can turn off: the module's parts that rest on a Claude Code surface a release may break. */
export const GATED = ['wake', 'messages', 'tasks-bridge', 'invite-band'] as const;
export type Gated = (typeof GATED)[number];
export interface Config {
  readonly home: string;
  /** The default member name, else the git name. */
  readonly name?: string;
  readonly invite: Pathway;
  /** How others reach this host over ssh (`user@host`), else the host's own name. */
  readonly sshAddr?: string;
  /** The listener's port; 0 lets the system pick one. */
  readonly port: number;
  /** The gated features turned off. */
  readonly off: readonly Gated[];
  readonly problems: readonly string[];
}

export type Env = Readonly<Record<string, string | undefined>>;

/** Every knob, by name: what the module hands the command hook it runs (module/command.ts), so both use one home. */
export const KNOBS = ['SUB_HUMAN_HOME', 'SUB_HUMAN_NAME', 'SUB_HUMAN_INVITE', 'SUB_HUMAN_SSH_ADDR', 'SUB_HUMAN_PORT', 'SUB_HUMAN_CC_OFF'] as const;
/** Set by the module on the command hook it runs: that run must be handed the module's home, never fall back. */
export const FROM_MODULE = 'SUB_HUMAN_FROM_MODULE';
/** The plugin's Invite through setting (plugin.json userConfig `invite`, in /config), as the module hands it to the
 *  command hook it runs; SUB_HUMAN_INVITE, set for a machine, comes before it. */
export const INVITE_SETTING = 'SUB_HUMAN_INVITE_SETTING';

/**
 * The environment of a command hook the module runs beneath it (module/command.ts): the knobs and HOME and PATH as its
 * session has them, and the home the module itself uses, always given, so the run can never fall back to another home.
 * The marker makes the CLI refuse a run that lost its home.
 */
export function commandEnv(got: Env): Record<string, string> {
  const env: Record<string, string> = { [FROM_MODULE]: '1', [HOME_KNOB]: homeDir(got, got.HOME ?? '') };
  for (const k of PASSED) {
    const value = got[k];
    if (value !== undefined && value !== '' && !(k in env)) env[k] = value;
  }
  return env;
}
const HOME_KNOB = KNOBS[0];
const PASSED: readonly string[] = [...KNOBS, INVITE_SETTING, 'HOME', 'PATH'];

/** How long things may take, in ms. */
export const TIMINGS = {
  /** Each git or claude call a command makes. */
  run: 3_000,
} as const;

const isPathway = (s: string): s is Pathway => PATHWAYS.some(p => p === s);
const isGated = (s: string): s is Gated => GATED.some(f => f === s);

export function readConfig(env: Env, userHome: string): Config {
  const problems: string[] = [];
  const set = (k: string): string | undefined => { const x = env[k]?.trim(); return x === '' ? undefined : x; };

  const knob = set('SUB_HUMAN_INVITE'), setting = set(INVITE_SETTING);
  const invite = knob ?? (setting !== undefined && isPathway(setting) ? setting : DEFAULT_INVITE);
  if (!isPathway(invite)) problems.push(`SUB_HUMAN_INVITE=${invite} is not ${either(PATHWAYS)}; ${setting !== undefined && isPathway(setting) ? setting : DEFAULT_INVITE} is used`);

  const portText = set('SUB_HUMAN_PORT') ?? '0';
  const port = parsePort(portText);
  if (port === null) problems.push(`SUB_HUMAN_PORT=${portText} is not a port; one is picked`);

  const off = (set('SUB_HUMAN_CC_OFF') ?? '').split(',').map(s => s.trim()).filter(s => s !== '');
  for (const f of off) if (!isGated(f)) problems.push(`SUB_HUMAN_CC_OFF names ${f}; only ${GATED.join(', ')} can be turned off`);

  const name = set('SUB_HUMAN_NAME');
  const sshAddr = set('SUB_HUMAN_SSH_ADDR');
  return {
    home: homeDir(env, userHome),
    ...(name !== undefined && { name }),
    invite: isPathway(invite) ? invite : setting !== undefined && isPathway(setting) ? setting : DEFAULT_INVITE,
    ...(sshAddr !== undefined && { sshAddr }),
    port: port ?? 0,
    off: off.filter(isGated),
    problems,
  };
}
