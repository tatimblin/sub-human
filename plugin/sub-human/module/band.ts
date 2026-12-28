// band: while I am the only one here in a room this machine hosts, one row above the prompt, `Room CODE.
// [ Invite someone ]` (`Room CODE created.` when this session just made it) (R30). SUB_HUMAN_CC_OFF=invite-band turns it
// off. Its one press makes an invite for nobody in particular, the way /room invite does by default (the same daemon op,
// the same refusal as one line), and copies what to send (how to install, then the line); no name or way in is asked.
// The row then says so, with copy again and cancel, and shows the line only if it couldn't be copied. No line is made
// before the press: a public one turns Tailscale Funnel on. The line is the secret: it is copied or drawn, never logged,
// never put in context. The row goes as soon as anyone else is here and on a leave, and offers a new invite once the
// line expires; nothing is drawn in -p or off the terminal. It takes no focus and has no digit hotkeys, since a bare
// digit in an empty prompt would press one.
import type { On, UiPressArgument } from 'claude-code';
import { INVITE_SETTING, readConfig } from '../config.js';
import { readAnswer } from '../core/api.js';
import { ANYONE, inviteText } from '../core/join.js';
import { err } from '../core/result.js';
import { why } from '../core/text.js';
import { request } from './bridge.js';
import { off, session } from './session.js';
import { others } from './status.js';

const CHECK_MS = 1000;
/**
 * The buttons' colour, Claude Code's own (a theme key, so light and dark themes both work). A Button draws its
 * `[ ` and ` ]` outside its children and inverts the whole on hover and focus, so a coloured child left the brackets
 * white; drawn `plain` with the brackets in the child, the inversion covers one colour.
 */
const ACCENT = 'claude';

/** An invite made from the band, until it is cancelled, expires or someone comes in; `copied` once it is on the clipboard. */
interface Made { readonly code: string; readonly line: string; readonly id: string; readonly expires: number; readonly copied: boolean }

export function registerBand(on: On, setting?: string): void {
  let made: Made | null = null;
  let interactive = false;
  let busy = false;
  let timer: { cancel(): void } | null = null;
  // what the row shows now, so a check redraws only when that changes
  const view = (): string => {
    const room = session.room, st = session.state;
    if (!interactive || !room || !st || !session.hosted || off(session, 'invite-band') || others(st, room.name).length) return '';
    return made?.code === room.code ? `invite:${made.id}:${made.copied}` : `alone:${room.code}:${session.opened === room.code}`;
  };

  // only an interactive session: -p draws no band, so it never starts the check
  on('session.start', { isInteractive: true }, async ($, e, next) => {
    const out = await next(e);
    timer?.cancel(); // a /clear or /resume starts the session again
    interactive = true;
    made = null;
    let shown = '';
    timer = $.clock.every(CHECK_MS, () => {
      void (async () => {
        if (made && (await $.clock.now()) >= made.expires) made = null;
        if (made && !view().startsWith(`invite:${made.id}`)) made = null; // someone came in, or I left
        const now = view();
        if (now !== shown) { shown = now; $.ui.invalidate('ui.render'); }
      })();
    });
    return out;
  });
  on('ui.render', { component: 'AbovePrompt', surface: 'terminal' }, ($, e, next) => {
    const room = session.room, st = session.state, shown = view();
    if (e.props.hasSurvey || !room || !st || !shown) return next(e);
    const { Box, Text, Button } = $.ui.resolve(e);
    const home = room.home;
    const fail = (line: string): void => { $.ui.log(line); };
    const button = (key: string, label: string, onPress: (press: UiPressArgument) => Promise<void>, hotkey?: string) =>
      Button({ key, label, ...(hotkey !== undefined && { hotkey }), plain: true, onPress, children: [Text({ color: ACCENT, children: [`[ ${label} ]`] })] });
    const copy = async (it: Made, press: UiPressArgument): Promise<void> => {
      const r = await $.ui.copy({ text: inviteText(it.line), surface: press.surface }).catch(() => ({ isCopied: false as const, reason: 'refused' }));
      if (!r.isCopied) fail(`nothing was copied (${r.reason}); select the line above the prompt instead.`);
      if (made?.id === it.id) made = { ...it, copied: r.isCopied };
      $.ui.invalidate('ui.render');
    };
    if (made?.code === room.code) {
      const it = made;
      const cancel = async (): Promise<void> => {
        const q = request({ op: 'uninvite', code: it.code, from: room.name, id: it.id }, home);
        const r = await $.http.fetch(q.url, q).then(x => readAnswer('uninvite', x), (x: unknown) => err(why(x)));
        if (!r.ok) fail(`the invite was not cancelled: ${r.error}`);
        made = null;
        $.ui.invalidate('ui.render');
      };
      return Box({
        flexDirection: 'row', flexWrap: 'wrap', columnGap: 2,
        children: [
          Text({ dimColor: true, children: [it.copied ? 'Invite copied.' : `Send this: /room join ${it.line}`] }),
          button('copy', it.copied ? 'copy again' : 'copy', press => copy(it, press), 'c'),
          button('cancel', 'cancel', cancel),
        ],
      });
    }
    const invite = async (press: UiPressArgument): Promise<void> => {
      if (busy) return;
      busy = true;
      try {
        const via = readConfig({ SUB_HUMAN_INVITE: await $.env.get('SUB_HUMAN_INVITE'), [INVITE_SETTING]: setting }, '').invite;
        const q = request({ op: 'invite', code: room.code, from: room.name, name: ANYONE, via }, home);
        const r = await $.http.fetch(q.url, q).then(x => readAnswer('invite', x), (x: unknown) => err(why(x)));
        if (!r.ok) { fail(`No invite was made: ${r.error}`); return; }
        made = { code: room.code, ...r.value, copied: false };
        await copy(made, press);
      } finally { busy = false; }
    };
    return Box({
      flexDirection: 'row', flexWrap: 'wrap', columnGap: 2,
      children: [
        Text({ dimColor: true, children: [`Room ${room.code}${session.opened === room.code ? ' created' : ''}.`] }),
        button('invite', 'Invite someone', invite),
      ],
    });
  });
}
