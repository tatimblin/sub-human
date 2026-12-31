/** screen: finding things on a terminal's screen, as text. Pure. */

export interface Spot { row: number, column: number }
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Where `what` stands on the screen (its first letter; rows and columns from 1), the last place when there are several. */
export function spot(screen: string, what: string): Spot | null {
  const want = squash(what).replace(/^\[\s*|\s*\]$/g, '').toLowerCase();
  if (want === '') return null;
  const lines = screen.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = (lines[i] ?? '').toLowerCase().lastIndexOf(want);
    if (at >= 0) return { row: i + 1, column: at + 1 };
  }
  return null;
}

/** The stretch from the start of `from` to the end of `to`, the shortest after the last `from`; `to` left out ends with `from`. */
export function stretch(screen: string, from: string, to: string): { start: Spot, end: Spot } | null {
  const a = spot(screen, from);
  if (!a) { // the words run over a line's end
    const s = span(screen, from, to);
    const spotOf = (i: number): Spot => { const before = screen.slice(0, i).split('\n'); return { row: before.length, column: (before.at(-1) ?? '').length + 1 }; };
    return s && { start: spotOf(s.start), end: spotOf(s.end - 1) };
  }
  if (squash(to) === '') return { start: a, end: { row: a.row, column: a.column + squash(from).length - 1 } };
  const lines = screen.split('\n'), want = squash(to).toLowerCase();
  for (let i = a.row - 1; i < lines.length; i++) {
    const at = (lines[i] ?? '').toLowerCase().indexOf(want, i === a.row - 1 ? a.column - 1 : 0);
    if (at >= 0) return { start: a, end: { row: i + 1, column: at + want.length } };
  }
  return null;
}

/**
 * Where a passage stands in a text, as someone marks it: from the first words to the last, whatever spaces and line
 * ends lie within. A link too long to repeat letter by letter is found by how it begins and ends.
 */
export function span(body: string, from: string, to: string): { start: number, end: number } | null {
  const at: number[] = [];
  let bare = '';
  for (let i = 0; i < body.length; i++) if (/\S/.test(body[i] ?? '')) { at.push(i); bare += (body[i] ?? '').toLowerCase(); }
  const tight = (s: string): string => s.replace(/\s+/g, '').toLowerCase();
  const cut = to.trim() === '' ? /^([^]+?)(?:…|\.\.\.)([^]*)$/.exec(from.trim()) : null;
  const a = tight(cut?.[1] ?? from), b = tight(cut?.[2] ?? to);
  if (a === '') return null;
  const place = (first: number, past: number): { start: number, end: number } | null => {
    const start = at[first], last = at[past - 1];
    return start === undefined || last === undefined ? null : { start, end: last + 1 };
  };
  let first = bare.lastIndexOf(a), past = first + a.length;
  if (first < 0) {
    if (a.length < 34) return null; // the shortest invite with a slip in it
    first = bare.lastIndexOf(a.slice(0, 20));
    const tail = first < 0 ? -1 : bare.indexOf(a.slice(-10), first);
    if (tail < 0) return null;
    past = tail + 10;
  }
  if (b === '') return place(first, past);
  const end = bare.indexOf(b, first);
  return end < 0 ? null : place(first, end + b.length);
}
/** A passage of a chat message, line ends as they stand. */
export function passage(body: string, from: string, to: string): string | null {
  const s = span(body, from, to);
  return s && body.slice(s.start, s.end);
}

/** What a terminal itself selects between two places: the lines as they stand, with their line ends. */
export function selection(screen: string, s: { start: Spot, end: Spot }): string {
  const lines = screen.split('\n').slice(s.start.row - 1, s.end.row);
  return lines.map((l, i) => l.slice(i === 0 ? s.start.column - 1 : 0, i === lines.length - 1 ? s.end.column : undefined)).join('\n');
}

// Claude Code's spinner line, its token counts and clocks change all the time without anything happening
const SPIN = /^\s*[·✢✳✶✻✽✺*∗]\s.*(?:…|\.\.\.).*$/;
/** The screen without what only ticks, so two looks are equal when nothing happened between them. */
export const still = (screen: string): string => screen.split('\n').filter(l => !SPIN.test(l)).map(l => l.replace(/\d+/g, '#').trimEnd()).join('\n').trim();
export const working = (screen: string): boolean => screen.split('\n').some(l => SPIN.test(l)) || /esc to interrupt/.test(screen);

/** A question card is up: a list with one choice picked. */
export const card = (screen: string): boolean => /^\s*❯\s*\d+\.\s/m.test(screen);

/** The lines of `now` that `was` didn't have, so a recording shows each once. */
export function added(was: string, now: string): string[] {
  const had = new Map<string, number>();
  for (const l of was.split('\n').map(squash)) had.set(l, (had.get(l) ?? 0) + 1);
  return now.split('\n').filter(l => {
    const k = squash(l), n = had.get(k) ?? 0;
    if (n > 0) { had.set(k, n - 1); return false; }
    return k !== '' && !/^[─━-]{12,}/.test(k);
  }).map(l => l.trimEnd());
}

/** Words that lead to a web page: an address, or a choice that opens one. */
export const link = (words: string): boolean => /^\s*\S*https?:\/\/\S+\s*$/i.test(words) || /\bopen (?:the |its |plugin )?(?:homepage|home page|repository|repo|web ?page|website|link|in (?:the |your )?browser)\b/i.test(words);

/** Claude Code shows a picture at its prompt as [Image #1]. */
export const picture = (screen: string): boolean => /\[Image #\d+\]/.test(screen);

/** Codes nobody types by hand: a run of 40 or more characters with no space, or an invite's 26 letters and digits. */
export const longCode = (s: string): string | null => /\S{40,}|\S*(?=[0-9a-z]*\d)(?=[0-9a-z]*[a-z])[0-9a-z]{26,}\S*/.exec(s)?.[0] ?? null;
