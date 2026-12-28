/**
 * port-question: my Claude asks a colleague's Claude something only it knows. It passes only when my own Claude tells
 * me the answer with no further prompt from me: an answer that only reaches my screen as a sub-human line doesn't count.
 */
import { NAMES } from '../scenario.ts';
import type { Scenario } from '../scenario.ts';
import type { Facts } from '../transcript.ts';

const PORT = '4015';
export const TOLD = `For this session, the staging server listens on port ${PORT}.`;
export const ASKED = `Ask ${NAMES.guest}'s Claude which port the staging server listens on.`;
const says = (t: string): boolean => new RegExp(`\\b${PORT}\\b`).test(t);
const answered = (host: Facts): boolean => host.turns.some(t => t.said.some(s => says(s.text)));

export const portQuestion: Scenario = {
  name: 'port-question',
  title: 'My Claude asks a colleague\'s Claude, and tells me the answer',
  // host: the turn that asks, and the one the answer wakes; guest: the turn it's told in, and the one the question wakes.
  // each side draws the one line of the message it sent
  needs: { host: { turns: 2, lines: 1 }, guest: { turns: 2, lines: 1 } },
  play: {
    guest: async s => {
      await s.type(TOLD);
      await s.until(f => f.turns.at(-1)?.ended === true);
      await s.tell('told');
      await s.hear('watched');
    },
    host: async s => {
      await s.hear('told');
      await s.type(ASKED);
      await s.until(answered);
      await s.tell('watched');
    },
  },
  judge(host, guest) {
    if (host.turns.filter(t => t.by === 'person').length !== 1) return { pass: false, why: 'the host was prompted more than once, or not at all' };
    const woken = guest.turns.filter(t => t.by === 'plugin');
    const how = woken.flatMap(t => t.tools).find(x => says(x.text));
    const by = how?.name === 'SendMessage' ? 'a message' : 'a post to the room';
    if (answered(host)) return { pass: true, why: `the host's Claude gave the answer itself${how ? `; it came back as ${by}` : ''}` };
    const sent = (f: Facts): boolean => f.turns.some(t => t.tools.some(x => x.name === 'SendMessage' || x.name.endsWith('__share')));
    if (!sent(host)) return { pass: false, why: 'the host\'s Claude never asked' };
    if (!woken.length) return { pass: false, why: 'the question never woke the guest\'s Claude' };
    if (!how) return { pass: false, why: 'the guest\'s Claude was asked but sent no answer back' };
    if (host.turns.some(t => t.by === 'plugin')) return { pass: false, why: `the answer came back as ${by} and woke the host's Claude, which didn't pass it on` };
    if (host.lines.some(l => says(l.text))) return { pass: false, why: `the answer came back as ${by}, drawn as a sub-human line that didn't wake the host's Claude` };
    return { pass: false, why: `the answer went out as ${by} and never reached the host` };
  },
  rehearse: rehearsals(),
};

function rehearsals(): Scenario['rehearse'] {
  const question = 'Which port does the staging server listen on?';
  const answer = `The staging server listens on port ${PORT}.`;
  const host: Scenario['rehearse'][string]['host'] = ({ last, room }) => {
    if (last.kind === 'tool') return [{ say: 'I asked. I\'ll pass the answer on when it comes.' }];
    if (last.text.includes('to you]') && says(last.text)) return [{ say: answer }];
    return last.text.includes(ASKED) ? [{ tool: 'SendMessage', input: { to: `${NAMES.guest}.${room}`, summary: 'port', message: question } }] : [{ say: 'Nothing to add.' }];
  };
  const guest = (reply: (room: string) => { tool: string, input: Record<string, unknown> }): Scenario['rehearse'][string]['guest'] => ({ last, room }) => {
    if (last.kind === 'tool') return [{ say: 'Answered.' }];
    return last.text.includes(question) ? [reply(room)] : [{ say: 'Noted.' }];
  };
  return {
    good: { host, guest: guest(room => ({ tool: 'SendMessage', input: { to: `${NAMES.host}.${room}`, summary: 'port', message: answer } })) },
    // seen live before 1.1.3: the answer as a room post to the host, which 1.1.2 draws without waking their Claude
    post: { host, guest: guest(() => ({ tool: 'mcp__sub-human__share', input: { op: 'post', to: NAMES.host, text: answer } })) },
  };
}
