// `/room invite [NAME] [--iroh|--public|--tailnet|--ssh]` (R30): one line for someone to type on their machine, with how
// to install sub-human, by iroh (the default unless the Invite through setting or SUB_HUMAN_INVITE says otherwise:
// neither side needs Tailscale, ssh or an account), Tailscale Funnel (public), Serve (tailnet only) or the joiner's own
// ssh login. A NAME only adds a warning to the host's card when someone else uses the line,
// for a person with several out. The line works once, and the host is asked to let them in when they type it. In no room,
// it first does what a bare /room does: the open room, else this folder's last, else a new one.
import type { Pathway } from '../core/api.js';
import { ANYONE, OPENED, inviteText, nameFrom, openedCode } from '../core/join.js';
import { bare } from './bare.js';
import type { Verb } from './types.js';
import { refused, say } from './types.js';

const FLAGS: Readonly<Record<string, Pathway>> = { '--iroh': 'iroh', '--public': 'public', '--tailnet': 'tailnet', '--ssh': 'ssh' };

export const invite: Verb = async (args, ctx) => {
  const flags = args.filter(a => a.startsWith('--'));
  const words = args.filter(a => !a.startsWith('--'));
  const name = words.length === 0 ? ANYONE : words.length === 1 ? nameFrom(words[0] ?? '') : null;
  const via = flags.length ? FLAGS[flags[0] ?? ''] : ctx.config.invite;
  if (name === null || flags.length > 1 || via === undefined) return refused('No invite was made. Type /room invite, or /room invite NAME; --iroh, --public, --tailnet or --ssh picks how they connect.');
  const before = await ctx.sessions.get(ctx.session);
  const at = before ? null : await bare([], ctx);
  const mine = before ?? await ctx.sessions.get(ctx.session);
  if (!mine) return refused(`No invite was made. ${at?.text ?? ''}`); // nobody joined, or several rooms are open
  // what joining did is said either way: the person is in the room now, invite or no invite
  const joined = at === null ? '' : `${openedCode(at.text) === null ? at.text : `${OPENED}${mine.code} as ${mine.name}.`}\n`;
  const r = await ctx.daemon.invite(mine.code, mine.name, name, via);
  if (!r.ok) return refused(`${joined}No invite was made: ${r.error}`);
  return say(`${joined}Send ${name === ANYONE ? 'them' : name} this. It works once, and you'll be asked to let them in:\n${inviteText(r.value.line)}`);
};
