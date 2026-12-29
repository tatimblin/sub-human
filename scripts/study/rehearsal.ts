/**
 * rehearsal: people and Claudes that follow a few fixed rules, for --rehearse. It plays any situation with the real
 * Claude Code and the real plugin, free and with no sign-in, so it checks the study itself: windows, clicks, copies,
 * chat, cards, clocks and cleanup. It says nothing about people or about Claude.
 */
import type { Act, Mind, View } from './person.ts';
import type { Reply } from '../live/rehearsal.ts';
import type { Side } from '../live/scenario.ts';
import { card } from './screen.ts';

const act = (does: Act['does'], what: string, feels: Act['feels'] = 'smooth'): Act => ({ sees: 'a scripted look', thinks: 'a scripted thought', feels, does, what, until: '' });

export function rules(side: Side, installed: boolean, alone: boolean): Mind {
  let ready = installed, pasted = '', told = false, asked = false;
  return (v: View) => {
    const s = v.screen, did = (t: string): boolean => v.before.some(b => b.includes(t));
    const line = v.chat.flatMap(m => (m.from.includes('(you') ? [] : m.text.split('\n'))).findLast(l => /\/room join \S/.test(l));
    const invite = line?.slice(line.indexOf('/room join'));
    const decide = (): Act => {
      if (s.startsWith('(Claude Code is closed')) return act('open_claude', '');
      if (card(s) || /enter to select/.test(s)) return act('press', 'enter');
      if (!ready) {
        if (!did('marketplace add')) return act('type', '/plugin marketplace add tatimblin/sub-human');
        ready = true;
        return act('type', '/plugin install sub-human@sub-human');
      }
      if (invite !== undefined && invite !== pasted && !/ in \w+-\d{4} as .*with/.test(s)) {
        if (v.copied !== invite) return act('copy_chat', invite);
        pasted = invite;
        return act('press', 'ctrl+v enter');
      }
      const check = /Tell the host: (\S+)\./.exec(s)?.[1];
      if (check !== undefined && !told) { told = true; return act('chat', `It says ${check}`); }
      if (/(?:expired|did not join|Nobody joined)/i.test(s) && !asked) { asked = true; return act('chat', 'It did not work. Can you send me another one?', 'confused'); }
      if (/so it joined no other/.test(s) && !did('/room leave')) { pasted = ''; return act('type', '/room leave'); }
      if (side === 'host' && s.includes('[ Invite someone ]')) return act('click', 'Invite someone');
      if (s.includes('Invite copied') && (!did('{paste}') || (v.chat.at(-1)?.text.includes('another one') === true))) return act('chat', '{paste}');
      if (s.lastIndexOf('Tell the host:') > s.lastIndexOf('You\'re in ')) return v.seconds > 200 ? act('give_up', 'nobody lets me in', 'stuck') : act('wait', '10');
      if (/Room [●○◐◌]/.test(s) || (alone && s.includes('Room empty'))) return did('say hello') ? act('done', 'it all shows on my screen') : act('type', 'say hello');
      if (side === 'host' && !did('/room') && !/Room /.test(s)) return act('type', '/room');
      return v.seconds > 100 ? act('give_up', 'nothing more happens', 'stuck') : act('wait', '10');
    };
    return Promise.resolve({ act: decide(), usd: 0 });
  };
}

/** A Claude that only says it did it, but for "run: COMMAND", which it tries to (check.ts). */
export const reply: Reply = ({ last }) => {
  const command = last.kind === 'prompt' ? /^run: (.+)/.exec(last.text.trim())?.[1] : undefined;
  return command === undefined ? [{ say: 'Done.' }] : [{ tool: 'Bash', input: { command, description: 'What was asked' } }];
};
