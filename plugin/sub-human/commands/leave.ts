// `/room leave`: this session leaves its room and keeps going (R3). Ending the session only marks it away. The tasks I
// still hold are named, since leaving doesn't release them: anyone in the room may now (#39).
import type { RoomState } from '../core/entries.js';
import { oneLine } from '../core/text.js';
import type { Ctx, Membership, Verb } from './types.js';
import { refused, say } from './types.js';
import type { Result } from '../core/result.js';
import { ok } from '../core/result.js';

export const leave: Verb = async (_args, ctx) => {
  const mine = await ctx.sessions.get(ctx.session);
  if (!mine) return say('This session is in no room.');
  const r = await leaveRoom(ctx, mine);
  if (!r.ok) return refused(`You're still in ${mine.code}: ${r.error}`);
  const s = await ctx.rooms.state(mine.code);
  return say([`You left ${mine.code}.`, ...(s.ok ? held(s.value, mine.name, mine.code) : [])].join(' '));
};

/** The tasks `name` still holds once they have left (another session as the name keeps them in), as one sentence. */
function held(s: RoomState, name: string, code: string): string[] {
  if (s.members.some(m => m.name === name && m.machine !== undefined)) return [];
  const mine = s.tasks.filter(t => t.status === 'claimed' && t.owner === name);
  if (!mine.length) return [];
  const list = mine.map(t => `#${t.n} (${oneLine(t.title, 80)})`).join(', ');
  return [`You still hold ${list}; anyone in ${code} can release ${mine.length === 1 ? 'it' : 'them'}.`];
}

/**
 * The one way a member leaves the room: `left` under the leave id the pointer was given at the join, so a retry is
 * stored once, and only when no other session pointer or pending handoff holds the name. No pointer: already left.
 */
export async function leaveRoom(ctx: Ctx, m: Membership): Promise<Result<null>> {
  const r = await ctx.daemon.leave(m.id);
  return r.ok ? ok(null) : r;
}
