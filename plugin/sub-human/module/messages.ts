// messages: a Claude's SendMessage to a colleague's Claude, caught at the sender (R6, ARCHITECTURE §6). The
// recipient's session.receive carries no sender, and native delivery would wake an idle recipient at once or interrupt
// a busy one, so a `to` of NAME.CODE for my room is answered `{isDelivered: true}` without `next` (honoured on 2.1.330,
// docs/internals/v2-risks.md) and carried by the daemon, stamped with my name: into the recipient's inbox on this
// machine, over the room's link to another; to one with no session, the room's host holds it for their next (R6). It
// is never written to the log. The recipient's follow.ts takes it and
// wake.ts wakes their Claude. A throwing session.send hook is skipped and the send goes native, so this one never
// throws: a send it can't carry is answered undelivered, with the reason the Claude reads. Claude Code draws a carried
// send only as "Delivered by a plugin hook", so the person sees one line of their own for each send this hook answers:
// `to bob's Claude: …` (Claude Code names the plugin before it; the mirror of the incoming line), or `didn't send to
// bob's Claude: why`, which never echoes the text. SUB_HUMAN_CC_OFF=messages leaves every send to Claude Code, said once.
import type { On, SessionSendResult } from 'claude-code';
import { readAnswer } from '../core/api.js';
import { asks } from '../core/deliver.js';
import { markLabel, oneLine, why } from '../core/text.js';
import type { RoomState } from '../core/entries.js';
import { secretIn } from '../core/secrets.js';
import { request } from './bridge.js';
import { off, once, session } from './session.js';

export function registerMessages(on: On): void {
  on('session.send', async ($, e, next) => {
    const room = session.room;
    const to = room && addressed(e.to, room.code);
    if (!room || to === null) return next(e);
    if (off(session, 'messages')) {
      if (once(session, 'off messages')) $.ui.log('not carrying Claude\'s messages to colleagues here (SUB_HUMAN_CC_OFF); Claude Code sends them itself.');
      return next(e);
    }
    let name = to;
    const say = (line: () => string): void => { try { $.ui.log(line()); } catch { /* a line never costs the send its answer */ } };
    const refused = (why: string): SessionSendResult => {
      say(() => unsentLine(name, why));
      return { isDelivered: false, reason: `sub-human didn't send it to ${to}.${room.code}: ${why}` };
    };
    try {
      name = recipient(to, session.state);
      if (name === room.name) return refused("that is this session's own name");
      const rule = secretIn(e.text);
      if (rule) return refused(`the text looks like it holds a secret (${rule}); send it without the secret`);
      const at = await $.clock.now();
      const q = request({ op: 'message', code: room.code, to: name, from: room.name, text: e.text }, room.home);
      const r = readAnswer('message', await $.http.fetch(q.url, q));
      if (!r.ok) return refused(r.error);
      // the answer may come as a post, which wakes my Claude only while it has a question open (R10)
      if (asks(e.text)) session.asked = { at, to: name, direct: true };
      say(() => sentLine(name, e.text, r.value !== null));
      return { isDelivered: true };
    } catch (x) {
      return refused(`sub-human didn't answer (${why(x)}); /room doctor says why`);
    }
  });
}

/**
 * The line a carried send draws: to whose Claude, and the text on one line, cut to about 100 characters; `held` when
 * they have no session now, so it waits for their next (R6).
 */
export function sentLine(name: string, text: string, held = false): string {
  return `to ${markLabel(name, 64)}'s Claude${held ? ', held until they\'re back' : ''}: ${oneLine(text, 100)}`;
}

/** The line a refused send draws: to whose Claude, and why; never the text, which may be what was refused. */
export function unsentLine(name: string, why: string): string {
  return `didn't send to ${markLabel(name, 64)}'s Claude: ${oneLine(why, 200)}`;
}

/**
 * The member a title's NAME names: itself, or for a second session's `bob-2` (pointers.ts titleFor) the member `bob`
 * when no member is called `bob-2`; the daemon carries it to each of that member's sessions.
 */
export function recipient(name: string, room: RoomState | null): string {
  const base = /^(.+)-\d+$/.exec(name)?.[1];
  const member = (n: string): boolean => room?.members.some(m => m.name === n) ?? false;
  return base !== undefined && !member(name) && member(base) ? base : name;
}

/**
 * The NAME of a `to` that is NAME.CODE for room `code`, or null for any other address. `to` is typed a string, but a
 * hook that throws lets the send go native, so anything else is checked, never assumed.
 */
export function addressed(to: unknown, code: string): string | null {
  if (typeof to !== 'string') return null;
  const dot = to.lastIndexOf('.');
  return dot > 0 && to.slice(dot + 1) === code ? to.slice(0, dot) : null;
}
