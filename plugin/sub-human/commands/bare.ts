// `/room [NAME] [ROOM]` (R1), as NAME, else SUB_HUMAN_NAME, else the git name: the room named, else the one
// room open here, else the room this cwd last used while a member, else a new one; several open, it takes the one this
// cwd last used, or lists them and joins none. The daemon decides (core/join.ts pick).
import { CODE } from '../core/api.js';
import { OPENED, nameFrom } from '../core/join.js';
import type { Ctx, Verb } from './types.js';
import { refused, say } from './types.js';

/** The oldest Claude Code the hooks module is known to load on; the READMEs name it too (contract tool-register). */
export const CC_NEEDED = '2.1.330';
/**
 * Where the hooks module isn't running, nothing would be shared (C1): the command joins nobody and says so. It can't
 * tell an older Claude Code from a policy, so it names both.
 */
export const MODULES_OFF: string = `Nobody joined: sharing needs Claude Code's hooks modules, which aren't running here. They need Claude Code ${CC_NEEDED} or newer (run claude update, then restart claude), and a managed machine's policy can turn them off.`;

export const bare: Verb = async (args, ctx) => {
  const code = args.find(a => CODE.test(a));
  const named = args.filter(a => a !== code);
  if (named.length > 1) return refused(`${named.join(' ')} is not one name; nobody joined. Type /room NAME.`);
  const asked = named[0];
  const mine = await ctx.sessions.get(ctx.session);
  if (mine) {
    return (code ?? mine.code) === mine.code && (asked === undefined || nameFrom(asked) === mine.name)
      ? say(`You're already in ${mine.code} as ${mine.name}.`)
      : refused(`This session is in ${mine.code} as ${mine.name}, so it joined no other. Type /room leave first.`);
  }
  const name = asked === undefined ? await defaultName(ctx) : nameFrom(asked);
  if (name === null) {
    return refused(asked === undefined
      ? 'Nobody joined: there is no git name to join as. Type /room NAME.'
      : `Nobody joined: ${asked} can't be a name (one lowercase word, not a verb, not ending in -digits). Type /room NAME.`);
  }
  const on = await ctx.daemon.pinged(ctx.session);
  if (!on.ok || !on.value) return refused(on.ok ? MODULES_OFF : `Nobody joined: ${on.error}`);
  const [repo, branch] = await Promise.all([
    ctx.run('git', ['rev-parse', '--show-toplevel'], ctx.cwd),
    ctx.run('git', ['branch', '--show-current'], ctx.cwd),
  ]);
  const where = { ...(repo ? { repo: repo.split('/').at(-1) ?? repo } : {}), ...(branch ? { branch } : {}) };
  // the daemon picks the room and joins on one chain (core/api.ts join), so two first opens make one room
  const r = await ctx.daemon.join({ id: ctx.session, cwd: ctx.cwd, name, leave: ctx.uuid(), ...(code !== undefined && { code }), ...where });
  if (!r.ok) return refused(`Nobody joined: ${r.error}`);
  if ('rooms' in r.value) return say(`Rooms open here: ${r.value.rooms.join(', ')}. Type /room ROOM to join one.`);
  const { code: room, title, opened, others } = r.value;
  if (opened) return say(`${OPENED}${room} as ${name}. Others on this machine type /room to join; /room invite brings someone from another machine.`);
  if (!others.length && SECOND.test(title)) return say(`You're in ${room} as ${name}. ${sameName(name)}`);
  return say(`You're in ${room} as ${name}${others.length ? `, with ${others.join(', ')}` : ''}.`);
};

/** The title of a second session under one name, `NAME-2.CODE` (core/api.ts titleFor): a name never ends in -digits. */
const SECOND = /-\d+\.[a-z]+-\d{4}$/;
/** For someone alone in two terminals, who would see nobody: two sessions under one name are one member (R5). */
const sameName = (name: string): string =>
  `Another session on this machine joined as ${name} too, so the two are one person and see nothing from each other. To try sub-human on your own, type /room leave here, then /room NAME with another name.`;

export async function defaultName(ctx: Ctx): Promise<string | null> {
  if (ctx.config.name !== undefined) return nameFrom(ctx.config.name);
  for (const key of ['user.name', 'user.email']) {
    const got = await ctx.run('git', ['config', '--get', key], ctx.cwd);
    const n = got ? nameFrom(key === 'user.email' ? got.split('@')[0] ?? '' : got) : null;
    if (n) return n;
  }
  return null;
}
