/**
 * people: who uses sub-human in a study. Each is a short description a separate Claude plays; what they know of
 * sub-human comes from the situation, never from here. The pairs mix people who know a lot with people who don't.
 */
export interface Person { name: string, git: string, about: string }

export const PEOPLE = {
  ann: {
    name: 'Ann', git: 'Ann Reyes',
    about: 'A backend developer who has used Claude Code every day for half a year. Comfortable in a terminal. Skims: reads the first line of a message and acts on it. Reads more only when stuck.',
  },
  bob: {
    name: 'Bob', git: 'Bob Okafor',
    about: 'A front-end developer. Has used Claude Code for about two months, and only by typing plain requests. Does not know its keyboard shortcuts. Knows git, but not networking words.',
  },
  cleo: {
    name: 'Cleo', git: 'Cleo Marsh',
    about: 'A product designer who started with Claude Code last week, on a colleague\'s advice. Rarely opens a terminal otherwise and worries about breaking something. Asks for help early.',
  },
  dev: {
    name: 'Dev', git: 'Dev Anand',
    about: 'A senior engineer in a hurry, ten things open at once. Expects tools to work without reading anything. Gives up on a tool that takes more than a few tries, and says so bluntly.',
  },
  eli: {
    name: 'Eli', git: 'Eli Novak',
    about: 'A security-minded developer. Reads every word before pressing anything, and wants to know what a prompt will do and who can see what before agreeing.',
  },
  fay: {
    name: 'Fay', git: 'Fay Lindqvist',
    about: 'A project manager who uses Claude Code for documents and notes, not code. Friendly and patient, but does not know what a repo, a host or a session is.',
  },
} as const satisfies Record<string, Person>;

export type Who = keyof typeof PEOPLE;
export const isWho = (s: string): s is Who => Object.hasOwn(PEOPLE, s);
