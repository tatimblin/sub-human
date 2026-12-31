/**
 * researcher: reads recordings of experiments and writes down what got in people's way. A researcher works alone,
 * reads only the recording, and isn't told which version of the plugin ran. What they saw and what they conclude are
 * kept apart, and a note whose quote isn't in the recording is dropped here, by the script.
 *
 * A second reading puts the notes of many experiments together. It only sorts: how many experiments a problem showed
 * up in is counted from the notes it points to, never taken from its word.
 */
import { ask } from './ask.ts';
import type { Asker } from './ask.ts';
import { field, list, text } from '../live/transcript.ts';

export const AREAS = ['install', 'open a room', 'invite', 'join', 'let in', 'know who is here', 'work together', 'messages', 'plans', 'leave and return', 'lost connection', 'errors', 'words'] as const;
export interface Note { id: string, quote: string, side: string, saw: string }
export interface Problem { id: string, title: string, area: string, notes: string[], cost: number, thinks: string, ideal: string }
export interface Reading { notes: Note[], problems: Problem[], well: string[], dropped: number }

const str = (description: string): object => ({ type: 'string', description });
const READING = {
  type: 'object', additionalProperties: false, required: ['notes', 'problems', 'well'],
  properties: {
    notes: { type: 'array', maxItems: 14, items: { type: 'object', additionalProperties: false, required: ['quote', 'side', 'saw'], properties: {
      quote: str('Words copied exactly from one line of the recording, 5 to 25 of them.'), side: str('Whose side, by name.'), saw: str('What happened, with no reason or judgement.') } } },
    problems: { type: 'array', maxItems: 7, items: { type: 'object', additionalProperties: false, required: ['title', 'area', 'notes', 'cost', 'thinks', 'ideal'], properties: {
      title: str('The problem in one plain sentence, as it hit the person.'), area: { type: 'string', enum: AREAS },
      notes: { type: 'array', minItems: 1, items: { type: 'integer' }, description: 'The numbers of the notes that show it, from 1.' },
      cost: { type: 'integer', enum: [1, 2, 3], description: '1: a moment\'s doubt; 2: extra steps, waiting or asking; 3: they failed, gave up or did the wrong thing.' },
      thinks: str('Why you think it happened. This is your conclusion, not what you saw.'), ideal: str('What the person would have met if this just worked. One sentence.') } } },
    well: { type: 'array', maxItems: 4, items: str('Something that went smoothly, in a sentence.') },
  },
};

const SYSTEM = `You are a user researcher. You read the recording of one session in which two people tried to do something with sub-human, a Claude Code plugin that puts people, each with their own Claude, in a shared "room". You look for whatever stood between the person and simply having it work.

The standard is products that just work: you open the box and it is on. Every step, question, wait, code to compare, word to look up and message to read needs a reason a person would accept. Security that protects people is a good reason, but it should cost them as little as it can.

First write notes: only what happened, each with an exact quote. Then, separately, the problems you conclude from them. Never invent. A session with no problems has none.

Lines marked (the room's own record) are what sub-human itself holds. Neither person saw them; they show whether what someone believed was so.

The people are played by a computer and their two computers are simulated, so leave these out, they are not sub-human's: lines marked (moderator); "nothing happened: ..." about keys, long codes or things not available on this computer; the folder question; anything about tmux; machine names being alike; the model's own speed; and anything Claude Code does by itself, unless sub-human causes it.`;

const flat = (s: string): string => s.replace(/[\s│|∷]+/g, ' ').replace(/[“”]/g, '"').replace(/[‘’]/g, '\'').trim().toLowerCase();
/** Whether the quote stands in the recording, line ends and spaces aside. */
export function quoted(recording: string, quote: string): boolean {
  const q = flat(quote).replace(/^["']|["']$/g, '').replace(/\s*(?:…|\.\.\.)$/, '');
  return q.length >= 8 && flat(recording).includes(q);
}

export function parseReading(raw: unknown, recording: string, tag: string): Reading {
  const kept = new Map<number, Note>();
  const all = list(field(raw, 'notes'));
  for (const [i, n] of all.entries()) {
    const quote = text(field(n, 'quote')).trim();
    if (quoted(recording, quote)) kept.set(i + 1, { id: `${tag}.${i + 1}`, quote, side: text(field(n, 'side')), saw: text(field(n, 'saw')) });
  }
  const problems = list(field(raw, 'problems')).flatMap((p, i): Problem[] => {
    const notes = list(field(p, 'notes')).flatMap(n => { const k = typeof n === 'number' ? kept.get(n) : undefined; return k ? [k.id] : []; });
    const cost = field(p, 'cost');
    return notes.length ? [{ id: `${tag}.p${i + 1}`, title: text(field(p, 'title')), area: text(field(p, 'area')), notes, cost: typeof cost === 'number' ? cost : 1, thinks: text(field(p, 'thinks')), ideal: text(field(p, 'ideal')) }] : [];
  });
  return { notes: [...kept.values()], problems, well: list(field(raw, 'well')).map(text), dropped: all.length - kept.size };
}

const MAX = 90_000;
export async function read(o: Asker, recording: string, about: string, tag: string): Promise<{ reading: Reading, usd: number }> {
  const body = recording.length > MAX ? `${recording.slice(0, MAX * 0.6)}\n[… part left out …]\n${recording.slice(-MAX * 0.4)}` : recording;
  const r = await ask(o, SYSTEM, `WHAT THIS SESSION LOOKED AT\n${about}\n\nTHE RECORDING\n${body}`, READING, 300_000);
  return { reading: parseReading(r.value, recording, tag), usd: r.usd };
}

export interface Theme { title: string, area: string, problems: string[], change: string, ideal: string, doubt: string }
export interface Next { situation: string, change: string, question: string }
const SORTING = {
  type: 'object', additionalProperties: false, required: ['themes', 'next'],
  properties: {
    themes: { type: 'array', maxItems: 24, items: { type: 'object', additionalProperties: false, required: ['title', 'area', 'problems', 'change', 'ideal', 'doubt'], properties: {
      title: str('The shared problem, in one plain sentence.'), area: { type: 'string', enum: AREAS }, problems: { type: 'array', items: { type: 'string' }, description: 'The ids of every problem that is this one.' },
      change: str('The smallest change to sub-human that would remove it, concrete enough to build.'), ideal: str('What a person would meet instead.'), doubt: str('What would make you wrong about this, or what the sessions can\'t show.') } } },
    next: { type: 'array', maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['situation', 'change', 'question'], properties: {
      situation: str('The situation to play again.'), change: str('Who plays it, or what about it to vary.'), question: str('What it would settle.') } } },
  },
};
/** One experiment a lead asks for, as a batch file has it; study.ts checks it like any other. */
export type Wanted = Record<string, unknown>;
const WANTED = {
  type: 'object', additionalProperties: false, required: ['experiments'],
  properties: { experiments: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['situation', 'host', 'guest', 'look', 'columns', 'question', 'hostGoal', 'guestGoal'], properties: {
    situation: str('The name of a situation.'), host: str('Who plays the host, by their short name.'), guest: str('Who plays the guest, someone else.'),
    look: { type: 'string', enum: ['classic', 'fullscreen'] }, columns: { type: 'integer', enum: [80, 110, 160] },
    question: str('What the researchers are to look at, asked so that it doesn\'t suggest the answer.'),
    hostGoal: str('Empty, or another goal for the host in their own words, for a case the situation doesn\'t cover. It says what they want, never how, and names no command.'),
    guestGoal: str('The same for the guest, or empty.') } } } },
};
const PLANNER = `You are the lead of a small user research team studying sub-human, a Claude Code plugin that puts people, each with their own Claude, in a shared "room". You have the problems found so far. Choose the next sessions so that they settle the most: whether a costly problem seen once or twice comes back with other people, another way of drawing the screen or another width; what lies behind it; and what nobody has met yet because no session went there. Spread them: no more than three on one problem. Don't try to confirm what you believe; pick sessions that could show you wrong.`;

export async function plan(o: Asker, n: number, sofar: string, situations: readonly string[], people: readonly string[]): Promise<{ wanted: Wanted[], usd: number }> {
  const r = await ask(o, PLANNER, `CHOOSE ${n} SESSIONS\n\nTHE SITUATIONS\n${situations.join('\n')}\n\nTHE PEOPLE\n${people.join('\n')}\n\nHOW CLAUDE CODE DRAWS\nclassic: in place, the mouse does nothing and the terminal copies what is marked; fullscreen: over the whole terminal, clicks work and Claude Code copies.\n\nWHAT WAS FOUND SO FAR\n${sofar.slice(0, 60_000)}`, WANTED, 420_000);
  const s = (x: unknown, k: string): string => text(field(x, k)).trim();
  // a goal that spells out a command would hand people the answer
  const goal = (g: string): string => (g.length > 500 || /(?:^|\s)\/\w/.test(g) ? '' : g);
  return { usd: r.usd, wanted: list(field(r.value, 'experiments')).slice(0, n).map(x => ({ situation: s(x, 'situation'), host: s(x, 'host').toLowerCase(), guest: s(x, 'guest').toLowerCase(), look: s(x, 'look'), columns: field(x, 'columns'), question: s(x, 'question').slice(0, 400),
    goals: { host: goal(s(x, 'hostGoal')), guest: goal(s(x, 'guestGoal')) } })) };
}

const SORTER = `You are the lead of a small user research team. Your researchers each read recordings of people using sub-human, a Claude Code plugin that puts people, each with their own Claude, in a shared "room", and listed problems. Sort the problems into themes: put together those a single change would fix, and keep apart those it wouldn't. Every problem id goes in one theme at most. The standard is products that just work, like a phone that is ready when you open the box: prefer removing a step to explaining it. Keep what protects people from strangers. Then say which sessions to run next, to settle what is still open.`;

export async function sort(o: Asker, problems: readonly (Problem & { session: string })[], situations: readonly string[]): Promise<{ themes: Theme[], next: Next[], usd: number }> {
  const rows = problems.map(p => `${p.id} [${p.session}; ${p.area}; cost ${p.cost}] ${p.title} | why: ${p.thinks} | ideal: ${p.ideal}`);
  const r = await ask(o, SORTER, `THE SITUATIONS YOU CAN PLAY\n${situations.join('\n')}\n\nTHE PROBLEMS\n${rows.join('\n')}`, SORTING, 420_000);
  const known = new Set(problems.map(p => p.id)), used = new Set<string>();
  const s = (o_: unknown, k: string): string => text(field(o_, k));
  const themes = list(field(r.value, 'themes')).map((t): Theme => ({ title: s(t, 'title'), area: s(t, 'area'), change: s(t, 'change'), ideal: s(t, 'ideal'), doubt: s(t, 'doubt'),
    problems: list(field(t, 'problems')).map(text).filter(id => known.has(id) && !used.has(id) && Boolean(used.add(id))) })).filter(t => t.problems.length > 0);
  return { themes, next: list(field(r.value, 'next')).map(n => ({ situation: s(n, 'situation'), change: s(n, 'change'), question: s(n, 'question') })), usd: r.usd };
}
