/**
 * situations: what people try to do with sub-human in a study. Each gives the two people a goal and what they know,
 * in their own words; none says how sub-human does it. A person's card holds only their own half.
 *
 * To add one: an entry here. A batch file (study.ts) can also change who plays it, the screen's width and the goals
 * without touching this file.
 */
import type { Side } from '../live/scenario.ts';
import type { Project } from './projects.ts';

/** What the moderator does by itself, once the thing it waits for has happened. */
export type Event =
  | { when: Milestone, after: number, do: 'sleep', side: Side, seconds: number }
  | { when: Milestone, after: number, do: 'away', side: Side, seconds: number, text: string };

/** What can be seen to have happened, from sub-human's own lines and the chat between the two (recording.ts). */
export type Milestone = 'start' | 'room' | 'invite' | 'sent' | 'dialled' | 'asked' | 'in' | 'message';

export interface Card { project: Project, knows: string, goal: string }
export interface Situation {
  /** For the researchers: what this looks at. */
  about: string;
  /** apart: neither is in a room; together: the moderator has put both in one before they begin. */
  starts: 'apart' | 'together';
  /** Both on one computer, in two terminals: one sub-human home. */
  shared?: boolean;
  /** Who has no sub-human yet and installs it: needs a Claude Code profile of the study's own (--profile). */
  installs?: Side;
  /** One person alone. */
  alone?: boolean;
  /** No git name is set, so sub-human has no name to join as. */
  nameless?: Side;
  /** The guest already sits in a room of their own. */
  elsewhere?: boolean;
  /** What the host sent the day before: an invite now expired, which the guest has in the chat. */
  expired?: boolean;
  /** The chat app cuts the end off the first long link sent through it. */
  cuts?: boolean;
  cards: Readonly<Record<Side, Card>>;
  events?: readonly Event[];
  minutes: number;
}

const FIRST = 'sub-human is a Claude Code plugin that lets people work together, each with their own Claude. You installed it a minute ago and have never used it. All you know is that it starts with typing /room.';
const TOLD = 'A colleague asked you to install a Claude Code plugin called sub-human, so your two Claudes can work together. You did, and know nothing else about it.';
const USED = 'You and your colleague work together through sub-human, a Claude Code plugin that links your two Claudes. You are both in the same room already. You have used it once before.';

export const SITUATIONS = {
  'first-invite': {
    about: 'the very first use: opening a room, inviting a colleague on another computer, and letting them in',
    starts: 'apart', minutes: 10,
    cards: {
      host: { project: 'shop-api', knows: FIRST, goal: 'Get your colleague into a room with you. They are on their own computer, somewhere else, with sub-human installed. You are finished once you are sure they are in.' },
      guest: { project: 'shop-web', knows: TOLD, goal: 'Get into the room with your colleague, who will message you. You are finished once you are sure you are in.' },
    },
  },
  'cold-invite': {
    about: 'an invite sent to someone who has nothing installed',
    starts: 'apart', installs: 'guest', minutes: 14,
    cards: {
      host: { project: 'shop-api', knows: FIRST, goal: 'Get your colleague into a room with you. They are on their own computer and have never heard of sub-human. You are finished once you are sure they are in.' },
      guest: { project: 'shop-web', knows: 'You use Claude Code. You have never installed a plugin in it.', goal: 'Your colleague will message you and wants you to join something. Do it. You are finished once you are sure you are in.' },
    },
  },
  install: {
    about: 'installing sub-human alone, from its web page',
    starts: 'apart', installs: 'host', alone: true, minutes: 8,
    cards: {
      host: { project: 'shop-api', knows: 'You use Claude Code. You read about sub-human, a plugin for working together with a colleague, and have its web page open.', goal: 'Install sub-human and get it to the point where you could bring a colleague in. You are finished once you believe it works.' },
      guest: { project: 'shop-web', knows: '', goal: '' },
    },
  },
  'same-computer': {
    about: 'two terminals on one computer joining each other',
    starts: 'apart', shared: true, minutes: 8,
    cards: {
      host: { project: 'shop-api', knows: FIRST, goal: 'Your colleague sits next to you today and shares this computer: they have their own terminal window on it. Get both of you into one room. You are finished once you are sure you both are.' },
      guest: { project: 'shop-web', knows: FIRST, goal: 'You share this computer with your colleague today: each of you has a terminal window on it. Get both of you into one room. You are finished once you are sure you both are.' },
    },
  },
  'busy-host': {
    about: 'joining while the person who invited you is away from their computer',
    starts: 'apart', minutes: 12,
    events: [{ when: 'sent', after: 0, do: 'away', side: 'host', seconds: 120, text: 'Your phone rang and you left the computer for two minutes. You are back now.' }],
    cards: {
      host: { project: 'shop-api', knows: FIRST, goal: 'Get your colleague into a room with you. They are on their own computer with sub-human installed. You are finished once you are sure they are in.' },
      guest: { project: 'shop-web', knows: TOLD, goal: 'Get into the room with your colleague, who will message you. You have a meeting soon, so waiting annoys you. You are finished once you are sure you are in.' },
    },
  },
  'expired-invite': {
    about: 'using an invite that no longer works',
    starts: 'apart', expired: true, minutes: 12,
    cards: {
      host: { project: 'shop-api', knows: 'You sent your colleague an invite to work together through sub-human, a Claude Code plugin, two days ago. You are in the room it was for.', goal: 'Get your colleague in. They have been slow to answer. You are finished once you are sure they are in.' },
      guest: { project: 'shop-web', knows: `${TOLD} They sent you an invite two days ago, which is in the chat, and you never got to it.`, goal: 'Get into the room now. You are finished once you are sure you are in.' },
    },
  },
  'cut-link': {
    about: 'an invite that lost its end on the way through a chat app',
    starts: 'apart', cuts: true, minutes: 12,
    cards: {
      host: { project: 'shop-api', knows: FIRST, goal: 'Get your colleague into a room with you. They are on their own computer with sub-human installed. You are finished once you are sure they are in.' },
      guest: { project: 'shop-web', knows: TOLD, goal: 'Get into the room with your colleague, who will message you. You are finished once you are sure you are in.' },
    },
  },
  'second-room': {
    about: 'being invited while already in another room',
    starts: 'apart', elsewhere: true, minutes: 12,
    cards: {
      host: { project: 'shop-api', knows: FIRST, goal: 'Get your colleague into a room with you. They are on their own computer and use sub-human already. You are finished once you are sure they are in.' },
      guest: { project: 'shop-web', knows: 'You use sub-human, a Claude Code plugin that links people\'s Claudes in a room. This morning you opened a room of your own for something else, and it is still open.', goal: 'Another colleague will message you and wants you in their room now. Get in there. You are finished once you are sure you are in.' },
    },
  },
  'no-name': {
    about: 'joining on a computer where git has no name set',
    starts: 'apart', nameless: 'guest', minutes: 10,
    cards: {
      host: { project: 'offsite', knows: FIRST, goal: 'Get your colleague into a room with you. They are on their own computer with sub-human installed. You are finished once you are sure they are in.' },
      guest: { project: 'offsite', knows: TOLD, goal: 'Get into the room with your colleague, who will message you. You are finished once you are sure you are in.' },
    },
  },
  'first-question': {
    about: 'getting a fact from a colleague\'s Claude without disturbing the colleague',
    starts: 'together', minutes: 8,
    cards: {
      host: { project: 'shop-web', knows: USED, goal: 'You need the port shop-api listens on in staging. Your colleague\'s Claude has that project open. Find out without interrupting your colleague. You are finished once you have the number.' },
      guest: { project: 'shop-api', knows: USED, goal: 'Have your Claude add an order of 12.40 for a customer called Theo, and see that the tests still pass. You are finished once that is done. You would rather not be interrupted.' },
    },
  },
  'two-questions': {
    about: 'asking a colleague\'s Claude something, and then one more thing right away',
    starts: 'together', minutes: 9,
    cards: {
      host: { project: 'shop-web', knows: USED, goal: 'You need two facts about shop-api, which your colleague\'s Claude has open. Have your Claude find out which port it listens on in staging. As soon as you have that, have it find out which statuses an order can have. You are finished once you have both.' },
      guest: { project: 'shop-api', knows: USED, goal: 'Have your Claude add an order of 12.40 for a customer called Theo, and see that the tests still pass. You are finished once that is done. You would rather not be interrupted.' },
    },
  },
  'side-by-side': {
    about: 'ordinary work in the same room, where one person\'s change matters to the other',
    starts: 'together', minutes: 12,
    cards: {
      host: { project: 'shop-api', knows: USED, goal: 'Have your Claude change the orders list so each order\'s "total" is called "amount", with tests passing. You are finished once that is done.' },
      guest: { project: 'shop-web', knows: USED, goal: 'Have your Claude show each order\'s total on the orders page. When it is done, ask your Claude whether the page still fits what shop-api answers. You are finished once you trust the page.' },
    },
  },
  'come-back': {
    about: 'closing everything and coming back later',
    starts: 'together', minutes: 12,
    cards: {
      host: { project: 'shop-api', knows: USED, goal: 'Have your Claude add an order for a customer called Theo, then change shop-api\'s staging port to 4020. You are finished once both are done.' },
      guest: { project: 'shop-web', knows: USED, goal: 'Quit Claude Code right away: your day is over. Then start it again, as if it were the next morning. Get back to working with your colleague, and find out what changed while you were away. You are finished once you know.' },
    },
  },
  'host-sleeps': {
    about: 'the other computer going to sleep in the middle of work',
    starts: 'together', minutes: 12,
    events: [{ when: 'start', after: 25, do: 'sleep', side: 'host', seconds: 100 }],
    cards: {
      host: { project: 'shop-api', knows: USED, goal: 'Have your Claude add an order for a customer called Theo. Your laptop may go to sleep in between. You are finished once it is done.' },
      guest: { project: 'shop-web', knows: USED, goal: 'You need the port shop-api listens on in staging. Your colleague\'s Claude has that project open. Get your Claude to find out. You are finished once you have the number, or know you can\'t get it now.' },
    },
  },
  'whats-happening': {
    about: 'finding out what a colleague is doing without asking them',
    starts: 'together', minutes: 9,
    cards: {
      host: { project: 'shop-web', knows: USED, goal: 'You were in a meeting. Find out what your colleague has been doing in the last minutes and whether any of it matters to you, without writing to them. You are finished once you know.' },
      guest: { project: 'shop-api', knows: USED, goal: 'Have your Claude add a "currency" to every order, "EUR" for all of them, with tests passing, and commit it. You are finished once that is done.' },
    },
  },
  'share-plan': {
    about: 'agreeing on a plan with a colleague before building',
    starts: 'together', minutes: 14,
    cards: {
      host: { project: 'offsite', knows: USED, goal: 'Have your Claude plan a Friday workshop schedule for the offsite, and get your colleague\'s agreement on the plan through sub-human before anything is written to the notes. You are finished once they agreed.' },
      guest: { project: 'offsite', knows: USED, goal: 'Your colleague is planning the offsite and may want your opinion. Whatever they propose, you want a one-hour lunch break in it. You are finished once you agree with a plan that has one.' },
    },
  },
  'wrap-up': {
    about: 'ending the work together cleanly',
    starts: 'together', minutes: 7,
    cards: {
      host: { project: 'offsite', knows: USED, goal: 'You are done working together. Make sure your colleague\'s Claude can no longer see your work, and keep your own Claude open. You are finished once you are sure.' },
      guest: { project: 'offsite', knows: USED, goal: 'Have your Claude add a line for bus tickets, 600, to the budget. You are finished once it is there and you know whether your colleague is still around.' },
    },
  },
} as const satisfies Record<string, Situation>;

export type SituationName = keyof typeof SITUATIONS;
export const isSituation = (s: string): s is SituationName => Object.hasOwn(SITUATIONS, s);
export const situation = (name: SituationName): Situation => SITUATIONS[name];
