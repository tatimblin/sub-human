// deliver: what one room event is for one member (ARCHITECTURE §7): nothing, context for their Claude's next prompt,
// a notice line for them, a wake, or a draw (a would-be wake shown to them, never submitted). Pure: the caller keeps
// `State` (its room fold, wakes and bursts) and passes back what each call returns. Only four things wake (R10): a
// person's line naming me, a colleague's Claude's direct message to mine, an answer to my Claude's open question, and
// the answer on a plan my Claude waits on (R21a). Broadcasts never do. Context is only what bears on my work (R15c) or
// overlaps it (R15d); the rest is counted by fold's updatesSince and left to the catch-up.
import type { By, Entry, RoomState } from './entries.js';
import { LIMITS, onPlan, versionOf, waitingOn } from './entries.js';
import { sha256 } from './hash.js';
import { tag } from './tasks.js';
import { datamark, markLabel, oneLine, ZERO_WIDTH } from './text.js';

export const WAKES_PER_HOUR = 6;
/** Drawn lines have their own hourly cap: they spend no wakes, so the wake budget alone wouldn't bound them. */
export const DRAWS_PER_HOUR = 6;
/** One wake per sender or question burst: what follows within this waits as context, a sender's then waking once (`due`). */
export const BURST_MS = 60_000;
/** A file I touched counts toward relevance and overlap for this long. */
export const RECENT_MS = 7_200_000;
/** The cap on one prompt's room context (R15a), estimated by `tokens`. */
export const CONTEXT_TOKENS = 400;
export const QUEUE_MAX = 40;
/** The notes one prompt's context carries whole (R15a, R22); the rest are counted, to be read in the plan. */
export const NOTES_MAX = 2;
const HOUR = 3_600_000;
const LINE_MAX = 300;
/** The cap on one wake prompt, in `tokens`' estimate: queued senders past it wait for the next (wake.ts). */
export const WAKE_TOKENS = 600;
/** A wake's text, kept with its lines: within WAKE_TOKENS with its label. */
export const WAKE_TEXT = 2000;

export type Input =
  | { readonly kind: 'entry'; readonly entry: Entry }
  /** A colleague's Claude's direct message to mine (SendMessage to NAME.CODE): never a log entry (R6). */
  | { readonly kind: 'message'; readonly from: string; readonly text: string; readonly at?: number }
  /** Files newly in a colleague's activity document (see `edits`). */
  | { readonly kind: 'edits'; readonly from: string; readonly files: readonly string[] };

export interface Me {
  readonly name: string;
  readonly code: string;
  /** Repo-relative files I edited or opened, with when. */
  readonly touched: readonly { readonly path: string; readonly at: number }[];
  /** Interfaces and files the plans I'm on name (`terms` of their text); my focus is read from the room. */
  readonly terms: readonly string[];
}

export interface State {
  readonly room: RoomState;
  /** When each wake of the last hour was submitted. */
  readonly wakes: readonly number[];
  /** When each line of the last hour was drawn (a draw not counted as unread). */
  readonly draws: readonly number[];
  /** A burst's key (`from:NAME`, `q:AT`) → when it last woke, or drew (`from:NAME:draw`). */
  readonly bursts: Readonly<Record<string, number>>;
  /** My Claude's open question, the newest: a post of its own, or a direct message (module/messages.ts). */
  readonly asked?: Asked | undefined;
  /**
   * The plan versions this session's person asked people to agree on (R21a): its Claude waits on each one's answer.
   * The caller adds them as it asks (module/plans.ts), or rebuilds them from the log after a restart (`waitsFrom`).
   */
  readonly waiting?: readonly Wait[];
}

/**
 * When my Claude asked, whom, and until when its answers ride along once one woke. `direct`: it asked by SendMessage,
 * which is never in the log, so `at` is this machine's clock and can't be compared with the host's on an entry.
 */
export interface Asked { readonly at: number; readonly to: string; readonly until?: number; readonly direct?: true }
/**
 * Whether a text my Claude sends to one colleague asks something, whose answer it waits for (R10): a `?` that ends a
 * word, whatever follows it ("which port? (asking for ann)"), or that ends a line. One in code or inside a link doesn't.
 */
export const asks = (text: string): boolean =>
  /\S\?[?!]*["'”’)\]*_]*(?=\s|$)|\?\s*$/m.test(text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g, 'code'));

export interface Wait { readonly name: string; readonly version: number }

/** One line of context for my Claude. `value` decides what survives the cap: overlap 3, about me 2, relevant 1. */
export interface Item {
  readonly at: number;
  readonly label: string;
  readonly text: string;
  readonly value: number;
  readonly overlap?: true;
  /** A note to pass on word for word (R22): its own datamarked block, outside the line cap (NOTES_MAX caps them). */
  readonly block?: true;
  /** A room task of mine, by its `[room CODE#N]` tag, said after the data for my Claude's native list (R24a). */
  readonly tag?: string;
  /** A direct message that started no turn: in news too, so one the cap cuts is counted, to be read there (R10). */
  readonly direct?: true;
  /** A follow-up in its sender's burst: the wake it is at `at`, unless a prompt takes it as context first (R10, `due`). */
  readonly later?: { readonly at: number; readonly key: string; readonly text: string };
}

export type Verdict =
  | { readonly kind: 'none' }
  | { readonly kind: 'notice'; readonly line: string }
  /** `line` is the dim line for the person (R15b); a burst's follow-up has none. */
  | { readonly kind: 'context'; readonly item: Item; readonly line?: string }
  /** `always`: the line is the person's too (a plan's answer), drawn even when the wake is submitted. */
  | { readonly kind: 'wake'; readonly text: string; readonly line: string; readonly always?: true }
  /**
   * Text that would wake but carries a command or URL (R10), whoever wrote it: shown to the person in `line`, never
   * submitted. After the first in a burst, or once the hour's wake budget is spent, `unread`: counted, not drawn.
   */
  | { readonly kind: 'draw'; readonly line: string; readonly unread: boolean };

export interface Delivered { readonly verdict: Verdict; readonly state: State }

const NONE: Verdict = { kind: 'none' };

export function deliver(input: Input, me: Me, state: State, now: number, budget: number = WAKES_PER_HOUR): Delivered {
  const s = prune(state, now);
  switch (input.kind) {
    case 'message': // one the room's host held while I was away says when it was sent (R6)
      return wake(s, me.code, now, budget, `from:${input.from}`, { direct: true, label: `${label(input.from, 'claude')}${held(input.at, now) ? `, sent ${utc(input.at ?? now)}` : ''}`, text: input.text, verb: 'messaged' });
    case 'edits': return { verdict: overlap(input.from, input.files, me, s.room, now), state: s };
    case 'entry': return onEntry(input.entry, me, s, now, budget);
  }
}

/** The files a member's activity document gained, as deliver's input, or null when it gained none. */
export function edits(before: readonly string[], after: { readonly name: string; readonly files: readonly string[] }): Extract<Input, { kind: 'edits' }> | null {
  const files = after.files.filter(f => !before.includes(f));
  return files.length ? { kind: 'edits', from: after.name, files } : null;
}

function onEntry(e: Entry, me: Me, s: State, now: number, budget: number): Delivered {
  const keep = (verdict: Verdict): Delivered => ({ verdict, state: s });
  const who = label(e.from, e.by);
  const item = (text: string, value: number, line = true, more: Pick<Item, 'block' | 'tag'> = {}): Extract<Verdict, { kind: 'context' }> => {
    const it: Item = { at: e.at, label: who, text, value, ...more };
    return { kind: 'context', item: it, ...(line && { line: oneLine(`${who}: ${text}`, LINE_MAX) }) };
  };
  const notice = (text: string): Verdict => ({ kind: 'notice', line: oneLine(text, LINE_MAX) });
  // an answer's note reaches the plan's author word for word (R22): a block of its own, never one clipped line
  const noted = (what: string, note: string | undefined): Verdict => (note ? item(`${what}. Their note, word for word:\n${note}`, 2, true, { block: true }) : item(what, 2));
  if (e.from === me.name && e.kind !== 'decision') {
    // my Claude's question: a post addressed to someone that asks something
    return e.kind === 'post' && e.by === 'claude' && e.to !== undefined && asks(e.text) ? { verdict: NONE, state: { ...s, asked: { at: e.at, to: e.to } } } : keep(NONE);
  }
  const room = s.room;
  switch (e.kind) {
    case 'post': {
      const toMe = names(e.text, e.to, me.name);
      const open = s.asked;
      if (toMe && open && e.from === open.to && (open.direct || e.at > open.at)) {
        const r = wake(s, me.code, now, budget, `q:${open.at}`, { label: who, text: e.text, verb: 'answered' });
        return r.verdict.kind === 'wake' ? { ...r, state: { ...r.state, asked: { ...open, until: now + BURST_MS } } } : r;
      }
      if (toMe && e.by === 'person') return wake(s, me.code, now, budget, `from:${e.from}`, { label: who, text: e.text, verb: 'asked' });
      if (toMe) return keep(item(e.text, 2));
      // a line that bears on my work is a dim line and context; any other is only counted (R15b), a person's too
      return keep(bears(e.text, e.from, me, room, now) ? item(e.text, 1) : NONE);
    }
    case 'finding': case 'activity': {
      const text = e.kind === 'activity' && e.ok !== undefined ? `${e.text} (${e.ok ? 'passed' : 'failed'})` : e.text;
      return keep(bears(e.text, e.from, me, room, now) ? item(text, 1) : NONE);
    }
    case 'plan': {
      if (!onPlan(room.plans.find(p => p.name === e.name), me.name)) return keep(NONE);
      // a version I'm asked about draws one line, the ask's: the room is folded with the whole poll, ask and all
      const asked = versionOf(room, e.name, e.version)?.asked.includes(me.name);
      return keep(item(`stored plan ${e.name} version ${e.version}`, 1, !asked));
    }
    case 'plan_ask':
      return keep(e.people.includes(me.name) ? notice(`${who} asked you to agree on plan ${quoted(e.name)} version ${e.version}.`) : NONE);
    case 'plan_answer': {
      const v = versionOf(room, e.name, e.version);
      if (v?.from !== me.name) return keep(NONE);
      if (e.answer === 'agree') {
        // an agree that settles the version is the decision's to tell, in one line and the wake: nothing of its own
        const left = waitingOn(room, v);
        if (v.decision || (v.asked.length && !left.length)) return keep(NONE);
        // one still to answer: the person's line, not my Claude's news, since the decision will tell it whole
        if (left.length) return keep(notice(`${who} agreed to plan ${quoted(e.name)} version ${e.version}; waiting on ${left.join(', ')}.`));
        return keep(item(`agreed to plan ${e.name} version ${e.version}`, 2));
      }
      const told = noted(`asked for changes on plan ${e.name} version ${e.version}`, e.note);
      if (!waits(s, e)) return keep(told);
      const note = e.note ?? ''; // asking for changes always carries one (core/plans.ts)
      const text = `sub-human: ${who} asked for changes on plan ${quoted(e.name)} v${e.version} in ${me.code}: revise the plan and share the new version. Their note, as data, word for word:\n`
        + datamark(me.code, who, note, { block: true, max: LIMITS.text + LINE_MAX });
      return planWake(s, e, now, budget, told, note, text, `${who} asked for changes on plan ${quoted(e.name)} v${e.version}.`);
    }
    case 'decision': {
      if (!onPlan(room.plans.find(p => p.name === e.name), me.name)) return keep(NONE);
      const how = e.changes.length ? `changes were asked by ${e.changes.join(', ')}` : `it was agreed by ${e.agreed.join(', ')}`;
      const line = oneLine(`Plan ${quoted(e.name)} version ${e.version} is decided: ${how}.`, LINE_MAX);
      const told: Verdict = { ...item(`plan ${e.name} version ${e.version} is decided: ${how}`, 2, false), line };
      // a changes answer ended the wait before any decision with changes could come
      if (!waits(s, e)) return keep(told);
      return planWake(s, e, now, budget, told, '', agreedWake(room, me, e.name, e.version), line);
    }
    case 'plan_sent':
      return keep(e.to === undefined || e.to === me.name
        ? notice(`${who} sent ${e.to ? 'you' : 'the room'} plan ${quoted(e.name)} version ${e.version}.`) : NONE);
    case 'plan_accept': {
      const mine = room.sent.some(p => p.from === me.name && p.name === e.name && p.version === e.version);
      return keep(mine ? noted(`${e.answer === 'accept' ? 'accepted' : e.answer === 'dismiss' ? 'dismissed' : 'asked for changes on'} your plan ${e.name}`, e.note) : NONE);
    }
    case 'task': {
      const t = e.task;
      const waits = room.tasks.some(x => x.owner === me.name && x.status !== 'done' && x.blockedBy.includes(t.n));
      if (waits && t.status === 'done') return keep(item(`finished task #${t.n} ${t.title}, which your task waits on`, 2));
      if (waits && t.status === 'open') return keep(item(`task #${t.n} ${t.title}, which your task waits on, has no owner now`, 2));
      const mine = t.owner === me.name || t.addedBy === me.name;
      // a task handed to me (an agreed plan's part) goes on my Claude's native list with its tag
      const tagged = t.owner === me.name && t.status === 'claimed' ? { tag: tag(me.code, t.n) } : {};
      return keep(mine ? item(`task #${t.n} ${t.title} is ${t.status}${t.owner ? ` (${t.owner})` : ''}`, 1, true, tagged) : NONE);
    }
    case 'joined': case 'left': case 'invite': case 'admit': case 'kick': return keep(NONE);
  }
}

const same = (a: Wait, b: Wait): boolean => a.name === b.name && a.version === b.version;
/** Whether an answer is on a plan version my Claude waits on. */
function waits(s: State, e: Wait): boolean {
  return (s.waiting ?? []).some(w => same(w, e));
}

/**
 * The waits a session rebuilds from the room's log on its first read (a restart, a resume): the asks its own person
 * made (`tag`, askerTag of its id) on a version still the latest, undecided and with no changes asked yet.
 */
export function waitsFrom(room: RoomState, entries: readonly Entry[], me: string, tag: string): readonly Wait[] {
  return entries.flatMap(e => {
    if (e.kind !== 'plan_ask' || e.from !== me || e.asker !== tag) return [];
    const v = room.plans.find(p => p.name === e.name)?.versions.at(-1);
    const open = v?.version === e.version && !v.decision && !v.answers.some(a => a.answer === 'changes');
    return open ? [{ name: e.name, version: e.version }] : [];
  });
}

/** A session's tag in the asks it makes: a hash of its id, so the log never holds the id itself. */
export async function askerTag(session: string): Promise<string> {
  return (await sha256(`asker:${session}`)).slice(0, 16);
}

const quoted = (name: string): string => `"${oneLine(name, 40)}"`;

/**
 * The answer on a waiting plan wakes my Claude, and it waits on that plan no more. `theirs` is the colleague text the
 * wake carries (a note), held to the command/URL rule; my own plan's part titles are not. One carrying a command or
 * URL, or a wake past the hour's budget, is the plain verdict instead (R10). There is no burst to debounce: one answer
 * ends one wait.
 */
function planWake(s: State, w: Wait, now: number, budget: number, plain: Verdict, theirs: string, text: string, line: string): Delivered {
  const done: State = { ...s, waiting: (s.waiting ?? []).filter(x => !same(x, w)) };
  if (runs(theirs) || s.wakes.length >= budget) return { verdict: plain, state: done };
  return { verdict: { kind: 'wake', text, line, always: true }, state: { ...done, wakes: [...s.wakes, now] } };
}

/** What an agreed plan of mine tells my Claude: build my parts, the tasks it handed me, by tag (R22a, R24a). */
function agreedWake(room: RoomState, me: Me, name: string, version: number): string {
  const mine = room.tasks.filter(t => t.plan?.name === name && t.plan.version === version && t.owner === me.name && t.status === 'claimed');
  const head = `sub-human: plan ${quoted(name)} v${version} is agreed in ${me.code}.`;
  if (!mine.length) return `${head} It hands you no part of your own; build it as planned.`;
  const tags = mine.map(t => tag(me.code, t.n)).join(', ');
  // the titles are the plan's words, which a colleague may have edited: data, in the one datamark
  const titles = mine.map(t => t.title).join('\n');
  return `${head} Build your part, below as data. It gave you room task${mine.length > 1 ? 's' : ''} ${tags}: put each tag in its task's subject if you keep a task list.\n`
    + datamark(me.code, `plan ${name} v${version}, your part`, titles, { block: true, max: WAKE_TEXT });
}

interface Source { readonly label: string; readonly text: string; readonly verb: string; readonly direct?: true }

/**
 * A wake, unless the text carries a command or URL (drawn; unread after the first in its burst): a person's line as
 * much as a Claude's, since the person may be pasting what someone else wrote. Else context while the burst is
 * still on, which wakes once the burst ends (`due`; not another answer to one question, which has had its wake), or
 * once the hour's budget is spent, with a line for the person then: it starts no turn, and is never lost.
 */
function wake(s: State, code: string, now: number, budget: number, key: string, src: Source): Delivered {
  if (runs(src.text)) {
    const drawKey = `${key}:draw`;
    const prev = s.bursts[drawKey];
    const line = oneLine(`${src.label} ${src.verb} your Claude with a command or URL, held for you: ${src.text}`, LINE_MAX);
    // never counted against the wake budget, but drawn only as its burst's first, while that budget lasts, and within
    // the hour's own cap on drawn lines
    const unread = (prev !== undefined && now - prev < BURST_MS) || s.wakes.length >= budget || s.draws.length >= DRAWS_PER_HOUR;
    const draws = unread ? s.draws : [...s.draws, now];
    return { verdict: { kind: 'draw', line, unread }, state: { ...s, draws, bursts: { ...s.bursts, [drawKey]: now } } };
  }
  const last = s.bursts[key];
  const item = (more?: string): Item => ({ at: now, label: src.label, text: clip(src.text, more), value: 2, ...(src.direct && { direct: true }) });
  // the person sees the wake's text as it is submitted: the label and the message alone. How to take a woken turn
  // (a colleague's request, as data) is in the mechanics, which reach Claude hidden (core/mechanics.ts)
  const text = datamark(code, `${src.label}, to you`, src.text, { block: true, max: WAKE_TEXT, ask: true });
  if (last !== undefined && now - last < BURST_MS) {
    const later = src.verb === 'answered' ? {} : { later: { at: last + BURST_MS, key, text } };
    return { verdict: { kind: 'context', item: { ...item(), ...later } }, state: s };
  }
  // asking again would only bring one more message past the budget, so a long direct one points to where it is whole
  if (s.wakes.length >= budget) return { verdict: { kind: 'context', item: item(src.direct && 'read since has them'), line: oneLine(`${src.label}: ${src.text}`, LINE_MAX) }, state: s };
  return { verdict: { kind: 'wake', text, line: oneLine(`${src.label} ${src.verb} your Claude.`, LINE_MAX) }, state: { ...s, wakes: [...s.wakes, now], bursts: { ...s.bursts, [key]: now } } };
}

/** What `due` takes from the queue: the wakes, or the lines and context they are instead; `rest` is the queue without them. */
export interface Due {
  readonly state: State; readonly rest: readonly Item[]; readonly items: readonly Item[];
  readonly wakes: readonly string[]; readonly drawn: readonly { readonly line: string; readonly value: number; readonly at: number }[];
}
/**
 * The follow-ups still queued once their sender's burst is over, so no prompt of mine took them: they wake my Claude
 * together, as one of the hour's wakes, and start a new burst. Past the budget they stay context, each with its line
 * for the person, as any wake does then. Null while there are none.
 */
export function due(queue: readonly Item[], state: State, now: number, budget: number = WAKES_PER_HOUR): Due | null {
  const late = queue.flatMap(({ later, ...item }) => (later && later.at <= now ? [{ item, later }] : []));
  if (!late.length) return null;
  const s = prune(state, now);
  const rest = queue.filter(i => !i.later || i.later.at > now);
  if (s.wakes.length >= budget) {
    return { state: s, rest, items: late.map(l => l.item), wakes: [], drawn: late.map(({ item }) => ({ line: oneLine(`${item.label}: ${item.text}`, LINE_MAX), value: item.value, at: item.at })) };
  }
  const bursts = Object.fromEntries(late.map(l => [l.later.key, now]));
  return { state: { ...s, wakes: [...s.wakes, now], bursts: { ...s.bursts, ...bursts } }, rest, items: [], wakes: late.map(l => l.later.text), drawn: [] };
}

/** A message that starts no turn rides as one context line: past it, how much more there is, and how to get it. */
function clip(text: string, more: string = 'ask again'): string {
  const one = oneLine(text, Number.MAX_SAFE_INTEGER);
  if (one.length <= LINE_MAX) return one;
  const keep = LINE_MAX - 48;
  return `${one.slice(0, keep)}… (${one.length - keep} more characters: ${more})`;
}

/** Two people on one file, or one on a file a plan names (R15d): told to both sides, so my own edits are checked too. */
function overlap(from: string, files: readonly string[], me: Me, room: RoomState, now: number): Verdict {
  const told = (line: string): Verdict => {
    const text = oneLine(line, LINE_MAX);
    return { kind: 'context', item: { at: now, label: 'overlap', text, value: 3, overlap: true }, line: text };
  };
  if (from === me.name) {
    // a colleague's activity document updated recently and holding the file: they edited it recently
    const by = (f: string) => room.members.find(m => m.name !== me.name && !m.kicked && m.activity && now - m.activity.at < RECENT_MS && m.activity.files.includes(f));
    for (const f of files) {
      const other = by(f);
      if (other) return told(`You are editing ${f}, which ${markLabel(other.name, 64)} edited recently.`);
    }
    const on = partners(room, me.name);
    const hit = files.find(f => me.terms.includes(f));
    return hit !== undefined && on.length ? told(`You are editing ${hit}, which a plan you are on with ${on.map(n => markLabel(n, 64)).join(', ')} names.`) : NONE;
  }
  const mine = recent(me, now);
  const named = interests(me, room);
  const hit = files.find(f => mine.includes(f)) ?? files.find(f => named.includes(f));
  if (hit === undefined) return NONE;
  return told(`${markLabel(from, 64)} is editing ${hit}, which ${mine.includes(hit) ? 'you edited recently' : 'a plan you are on names'}.`);
}

/** Whether an update bears on my work (R15c): naming me, from someone on a plan with me, or naming a file I touched or a term of mine. */
function bears(text: string, from: string, me: Me, room: RoomState, now: number): boolean {
  if (mentions(text.toLowerCase(), me.name.toLowerCase()) || partners(room, me.name).includes(from)) return true;
  const files = recent(me, now).flatMap(p => [p, ...basename(p)]);
  return [...files, ...interests(me, room)].some(t => mentions(text, t));
}

/** Who is on a live plan with me: one undecided, or whose latest decision is on its newest version. */
function partners(room: RoomState, me: string): readonly string[] {
  return room.plans.flatMap(p => {
    const v = p.versions.at(-1);
    if (p.versions.some(x => x.decision) && !v?.decision) return [];
    const on = v ? [v.from, ...v.asked] : [];
    return on.includes(me) ? on.filter(n => n !== me) : [];
  });
}

function recent(me: Me, now: number): readonly string[] {
  return me.touched.filter(t => now - t.at < RECENT_MS).map(t => t.path);
}

function interests(me: Me, room: RoomState): readonly string[] {
  const focus = room.members.find(m => m.name === me.name)?.focus?.text;
  return [...me.terms, ...(focus ? terms(focus) : [])];
}

/** The basename of a path worth matching alone (`store.js`, not `a.c`), as zero or one names. */
function basename(p: string): readonly string[] {
  const b = p.split('/').at(-1) ?? '';
  return b !== p && b.length >= 6 && b.includes('.') ? [b] : [];
}

function mentions(text: string, term: string): boolean {
  const at = text.indexOf(term);
  if (at < 0) return false;
  const edge = (c: string | undefined): boolean => c === undefined || !/[\w/-]/.test(c);
  return edge(text[at - 1]) && edge(text[at + term.length]);
}

/** The interfaces and files a text names: `backticked` spans, paths, file names, camelCase names, `GET /route`s. */
export function terms(text: string): readonly string[] {
  const found = [
    ...[...text.matchAll(/`([^`\n]{3,80})`/g)].map(m => m[1]),
    ...(text.match(/\b(?:GET|POST|PUT|PATCH|DELETE) \/[\w/.:{}-]*|(?:[\w.-]+\/)+[\w.-]+|\b[\w-]+\.[a-z]{1,4}\b|\b[a-z]+[A-Z]\w*/g) ?? []),
  ];
  return [...new Set(found.flatMap(t => (t && t.trim().length >= 3 ? [t.trim()] : [])))];
}

/** Whether a line names me: addressed to me, starting `me,` or `me:`, or with `@me` in it. */
export function names(text: string, to: string | undefined, me: string): boolean {
  if (to === me) return true;
  const n = me.toLowerCase();
  const t = text.toLowerCase();
  return t.startsWith(`${n},`) || t.startsWith(`${n}:`) || mentions(t, `@${n}`);
}

// The command/URL rule (R10) is one layer: it keys on a URL, a code block or a command word with the subcommand or
// flag that makes it a command, so prose that only names a tool ("git history shows", "curl returned 404") passes.
// The other layer is the mechanics' rule for a woken turn: a colleague's request, with running commands left to the person.
const URL = /\b(?:https?|hxxps?|ftp|ssh|file):\/\/|\bwww\.[a-z0-9-]+\.|\b[\w.-]+\/\S*\.(?:sh|ps1|exe)\b|\w\[\.\]\w/i;
const CODE = /```|^\s*\$ |`\s*(?:\.\/|(?:sudo|curl|wget|bash|sh|zsh|rm|chmod|chown|mv|cp|dd|npm|npx|pnpm|yarn|node|python3?|pip3?|git|make|docker|kubectl|ssh|scp|eval|exec|source|brew|cargo|go|deno|bun)\b)/im;
const COMMAND = new RegExp([
  String.raw`\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|run|exec|x|dlx|publish)\b`,
  String.raw`\bgit\s+(?:push|reset|clean|rebase|checkout|commit|am|apply|config|branch\s+-D)\b`,
  String.raw`\buvx\s+\w`, String.raw`\bpipx\s+(?:run|install)\b`, String.raw`\bdeno\s+run\b`, String.raw`\b(?:perl|ruby|osascript)\s+-e\b`,
  String.raw`\bssh\s+(?:-\w|\S+@)`, String.raw`\bscp\s+(?:-\w|\S+:)`, String.raw`\bcrontab\s+-[re]\b`, String.raw`\bsed\s+-i\b`,
  String.raw`>>\s*~\/\.`, String.raw`\bsource\s+\S+\.(?:sh|bash|zsh)\b`, String.raw`\beval\s+["'$(]`, String.raw`\bfind\b.*\s-delete\b`,
  String.raw`\bdocker[\s-]compose\s+up\b`, String.raw`\bkubectl\s+(?:delete|apply|exec)\b`, String.raw`\bterraform\s+(?:destroy|apply)\b`,
  String.raw`\bpip3?\s+install\b`, String.raw`\brm\s+-`, String.raw`\bcurl\b.*\|\s*(?:ba|z)?sh\b`, String.raw`\bwget\s+\S`,
  String.raw`\b(?:ba|z)?sh\s+-c\b`, String.raw`\bpython3?\s+-c\b`, String.raw`\bchmod\s+[+\-\d]`, String.raw`\bsudo\s+(?!(?:is|was|not|for|access|rights)\b)\w`,
  String.raw`\bnpx\s+\w`, String.raw`\bnode\s+-e\b`, String.raw`\bdocker\s+(?:run|exec)\b`,
  String.raw`\bmake\s+(?!sure\b|it\b|the\b|a\b|an\b|this\b|that\b|them\b|sense\b|use\b|room\b|one\b)\w`,
  String.raw`\b(?:brew|cargo)\s+install\b`, String.raw`\bgo\s+(?:install|run)\b`, String.raw`\bkill\s+-`, String.raw`\bdd\s+if=`,
  String.raw`\bmv\s+~`, String.raw`\bapt(?:-get)?\s+install\b`, String.raw`\bpowershell\s+-c`, String.raw`\biex\b`, String.raw`\|\s*(?:ba|z)?sh\b`,
].join('|'), 'i');

/** Whether a text carries a command or URL to run, judged after folding lookalikes (NFKC) and dropping zero-widths. */
export function runs(text: string): boolean {
  const t = text.normalize('NFKC').replace(ZERO_WIDTH, '');
  return URL.test(t) || CODE.test(t) || COMMAND.test(t);
}

/** A message older than a minute was held for me, not sent just now. */
export const held = (at: number | undefined, now: number): boolean => at !== undefined && now - at > 60_000;
/** `Tue 14:05 UTC` */
function utc(at: number): string {
  const d = new Date(at);
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] ?? ''} ${d.toISOString().slice(11, 16)} UTC`;
}

/** A member as drawn: one line, no brackets, so a name can't close a label and open another. */
function label(from: string, by: By): string {
  return by === 'claude' ? `${markLabel(from, 64)}'s Claude` : markLabel(from, 64);
}

/** One datamarked line: who it is from, and the text on one line with no way to forge another label. */
function mark(it: Item, code: string): string {
  // a note is at most LIMITS.text and our words before it are under one line, so a whole note is never cut
  if (it.block) return datamark(code, it.label, it.text, { block: true, max: LIMITS.text + LINE_MAX });
  // a tag can't come from the data, which has every `[room` defused
  return `${datamark(code, it.label, it.text, { max: LINE_MAX })}${it.tag ? ` · for your task list: ${it.tag}` : ''}`;
}

function prune(s: State, now: number): State {
  const bursts = Object.fromEntries(Object.entries(s.bursts).filter(([, at]) => now - at < BURST_MS));
  const asked = s.asked && now - s.asked.at < HOUR && (s.asked.until === undefined || now < s.asked.until) ? s.asked : undefined;
  const { asked: _a, ...rest } = s;
  const hour = (ats: readonly number[]) => ats.filter(at => now - at < HOUR);
  return { ...rest, wakes: hour(s.wakes), draws: hour(s.draws), bursts, ...(asked && { asked }) };
}

/** A cheap token estimate: about four characters a token. */
export function tokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** The queue with `item` added; past `max`, the lowest-value, then oldest, items go first. */
export function enqueue(queue: readonly Item[], item: Item, max: number = QUEUE_MAX): readonly Item[] {
  const q = [...queue, item];
  while (q.length > max) q.splice(q.indexOf(rank(q).at(-1) ?? item), 1);
  return q;
}

/**
 * The queue as one prompt's context: datamarked lines, oldest first, within the cap; lowest-value and oldest dropped
 * first, the direct messages among them counted in one line. Then the NOTES_MAX newest notes, each a whole block the
 * cap never cuts, after a line counting any others; the blocks come last, so no line follows one that it could pass for.
 */
export function context(queue: readonly Item[], code: string, cap: number = CONTEXT_TOKENS): string {
  const kept: Item[] = [];
  const direct = queue.filter(x => x.direct);
  let used = direct.length > 1 ? tokens(cutLine(direct.length)) + 1 : 0; // the count's own room, should one be cut
  for (const it of rank(queue.filter(x => !x.block))) {
    const n = tokens(mark(it, code)) + 1;
    if (used + n <= cap) { kept.push(it); used += n; }
  }
  const notes = queue.filter(x => x.block).sort((a, b) => b.at - a.at);
  const more = notes.length - NOTES_MAX;
  const count = more > 0 ? [`sub-human: ${more} more note${more === 1 ? '' : 's'} on plans: read the plan for each, word for word.`] : [];
  const cut = kept.length ? direct.filter(x => !kept.includes(x)).length : 0;
  const byAge = (a: Item, b: Item): number => a.at - b.at;
  return [...kept.sort(byAge).map(it => mark(it, code)), ...(cut ? [cutLine(cut)] : []), ...count, ...notes.slice(0, NOTES_MAX).sort(byAge).map(it => mark(it, code))].join('\n');
}

const cutLine = (n: number): string => `sub-human: ${n} more message${n === 1 ? '' : 's'} to you didn't fit here: the read tool's since has them.`;

function rank(q: readonly Item[]): Item[] {
  return [...q].sort((a, b) => b.value - a.value || b.at - a.at);
}
