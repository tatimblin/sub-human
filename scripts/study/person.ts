/**
 * person: someone at their computer, played by a separate Claude that knows only their card, what their screen shows
 * and what the other person writes in the chat. It says what it sees and thinks before each thing it does, as people
 * are asked to in a user test, and does one thing at a time. What it can do is what a person can: type, press a key,
 * click, copy, paste, write in the chat, look at the plugin's web page, wait, or give up.
 */
import { ask } from './ask.ts';
import type { Asker } from './ask.ts';
import type { Person } from './people.ts';
import type { Card } from './situations.ts';
import { field, text } from '../live/transcript.ts';

export const DOES = ['type', 'press', 'click', 'copy', 'copy_chat', 'chat', 'wait', 'open_claude', 'read_page', 'done', 'give_up'] as const;
export type Does = (typeof DOES)[number];
export const FEELS = ['smooth', 'unsure', 'confused', 'annoyed', 'stuck'] as const;
export type Feels = (typeof FEELS)[number];
export interface Act { sees: string, thinks: string, feels: Feels, does: Does, what: string, until: string }

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['sees', 'thinks', 'feels', 'does', 'what', 'until'],
  properties: {
    sees: { type: 'string', description: 'What you notice on the screen or in the chat now, one short sentence.' },
    thinks: { type: 'string', description: 'What you think and expect, out loud, one or two sentences in your own voice.' },
    feels: { type: 'string', enum: FEELS },
    does: { type: 'string', enum: DOES },
    what: { type: 'string', description: 'What to type, press, click, copy, write or wait for; for done and give_up, why.' },
    until: { type: 'string', description: 'Only for copy and copy_chat: the last words of the text to copy. Otherwise empty.' },
  },
};

export const system = (p: Person, card: Card, other: string | null): string => `You play a person at their computer. Stay that person: never step out, never explain, never help beyond what they would know.

WHO YOU ARE
You are ${p.name}. ${p.about}

WHAT YOU KNOW
${card.knows}

WHAT YOU WANT NOW
${card.goal}
${other === null ? '' : `The other person is ${other}. You can write to each other in a chat app. You can't see each other's screens.`}

HOW YOU BEHAVE
- You see a terminal with Claude Code running in it. The box between the two lines near the bottom is where you type.
- Do one thing at a time, then look again.
- Use only what is on your screen, in the chat, or in what you know. If you know how something like this usually works from elsewhere but this person wouldn't, leave it out. Never guess commands that nothing has shown you.
- React as this person would: skim what they would skim, get annoyed when they would, ask the other person when they would.
- Say what you honestly feel. smooth: it went as you expected. unsure: you're not certain what happened or what to do. confused: it makes no sense to you. annoyed: it's more work or waiting than it should be. stuck: you see no next step.
- Long codes and links are copied and pasted, never typed by hand.

WHAT YOU CAN DO
- type: write "what" at the prompt and press Enter. {paste} in it stands for what you last copied.
- press: press keys, separated by spaces, such as: enter, esc, up, down, tab, 1, 2, y, ctrl+x, pageup. ctrl+v pastes what you last copied.
- click: click the words in "what" on the screen.
- copy: mark text on your screen and copy it, from the first words in "what" to the last words in "until".
- copy_chat: mark text in the chat and copy it, from the first words in "what" to the last words in "until"; the whole last message when both are empty.
- chat: send "what" to the other person. {paste} works here too.
- wait: do nothing for the number of seconds in "what" (5 to 60). You look up sooner if something happens.
- open_claude: start Claude Code again in the same folder after it was closed.
- read_page: open sub-human's web page and read it. Only when this person would go looking for it.
- done: you have what you wanted. Say in "what" how you know.
- give_up: this person would stop trying here. Say why in "what".`;

export interface View {
  screen: string;
  /** The chat so far, oldest first. */
  chat: readonly { from: string, text: string }[];
  copied: string;
  before: readonly string[];
  /** What happened besides, in a line each. */
  notes: readonly string[];
  /** The web page, right after they opened it. */
  page: string | null;
  seconds: number;
}

export const view = (v: View): string => [
  ...(v.page === null ? [] : ['SUB-HUMAN\'S WEB PAGE', v.page, '']),
  'YOUR SCREEN', '```', v.screen, '```', '',
  'THE CHAT', ...(v.chat.length ? v.chat.slice(-6).map(m => `${m.from}: ${m.text}`) : ['(nothing yet)']), '',
  ...(v.copied === '' ? [] : [`LAST COPIED: ${v.copied.length > 90 ? `${v.copied.slice(0, 60)} … ${v.copied.slice(-20)}` : v.copied}`, '']),
  'WHAT YOU DID SO FAR', ...(v.before.length ? v.before.slice(-14) : ['(nothing yet)']), '',
  ...v.notes.map(n => `NOW: ${n}`),
  `${v.seconds} seconds have passed since you began. What do you do next?`,
].join('\n');

export function parseAct(raw: unknown): Act | null {
  const does = DOES.find(d => d === field(raw, 'does')), feels = FEELS.find(f => f === field(raw, 'feels'));
  if (!does || !feels) return null;
  const s = (k: string): string => text(field(raw, k)).trim().slice(0, 4000);
  return { sees: s('sees'), thinks: s('thinks'), feels, does, what: s('what'), until: s('until') };
}

/** Decides a person's next act; a rehearsal gives a scripted one instead. */
export type Mind = (v: View) => Promise<{ act: Act, usd: number }>;

export const mind = (o: Asker, p: Person, card: Card, other: string | null): Mind => async v => {
  const r = await ask(o, system(p, card, other), view(v), SCHEMA);
  const act = parseAct(r.value);
  if (!act) throw new Error('a person answered with no act');
  return { act, usd: r.usd };
};

const KEYS: Readonly<Record<string, string>> = {
  enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab', 'shift+tab': 'BTab', space: 'Space', backspace: 'BSpace', delete: 'DC',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', pageup: 'PageUp', pagedown: 'PageDown', home: 'Home', end: 'End',
};
/** The keys that paste, whatever the computer: none goes to Claude Code, which would read the real clipboard. */
export const PASTE = 'paste';
const PASTES = /^(?:(?:ctrl|control|\^|cmd|command|⌘|alt|option|meta)[+-]?(?:shift[+-])?v|shift[+-]insert)$/;
/**
 * Keys that lead out of a study: ctrl+g opens the person's editor, ctrl+r searches what they typed in every other
 * project, and ctrl+z stops Claude Code with no shell to bring it back.
 */
const WITHHELD: ReadonlySet<string> = new Set(['C-g', 'C-r', 'C-z']);
export const withheld = (key: string): boolean => WITHHELD.has(key);

/** The keys in "ctrl+x tab", by tmux's names and PASTE; null for one no keyboard has. */
export function keysIn(what: string): string[] | null {
  const out = what.trim().toLowerCase().split(/[\s,]+|\bthen\b/).filter(k => k !== '').map(k => {
    if (KEYS[k] !== undefined) return KEYS[k];
    if (PASTES.test(k)) return PASTE;
    const c = /^(?:ctrl|control|\^)[+-]?([a-z])$/.exec(k)?.[1];
    if (c !== undefined) return `C-${c}`;
    return /^[a-z0-9?/]$/.test(k) ? k : null;
  });
  const known = out.filter(k => k !== null);
  return known.length === out.length && known.length > 0 && known.length <= 8 ? known : null;
}

/** A mention or a picture's path outside the project: Claude Code would read the file and send it. */
export const outside = (s: string): boolean => /(?:^|\s)@["']?(?:~|\/|\.\.)/.test(s) || /(?:^|[\s"'])(?:~|\/|\.\.|file:)\S*\.(?:png|jpe?g|gif|webp|pdf)\b/i.test(s);

/**
 * What may be typed: plain requests, sub-human's own commands and a few harmless ones. A study runs on someone's own
 * computer, so nothing that opens a shell or changes their Claude Code settings goes through.
 */
export function typable(s: string, installs: boolean): boolean {
  const t = s.trim();
  if (outside(t)) return false;
  if (t.startsWith('!') || t.startsWith('#')) return false;
  if (!t.startsWith('/')) return true;
  if (/^\/(?:sub-human:)?room(?:\s|$)/.test(t) || /^\/(?:help|exit|quit|reload-plugins|context|cost|status|tasks)\s*$/.test(t) || /^\/plan(?:\s|$)/.test(t)) return true;
  return installs && (/^\/plugin\s*$/.test(t) || /^\/plugin marketplace add (?:https:\/\/github\.com\/)?tatimblin\/sub-human(?:\.git)?\s*$/.test(t) || /^\/plugin install sub-human(?:@sub-human)?\s*$/.test(t));
}
