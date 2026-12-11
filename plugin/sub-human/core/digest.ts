// digest: what a member missed while away (R16b), from the log's entries after their read place. Ranked by why each
// bears on them, never by time alone: what is for them first, then plans and decisions, then findings and posts, then
// tasks at their last state; commits and test runs are only counted, so a busy day's runs never push a finding out.
// Pure and bounded: the person gets one line, their Claude the text once, beside their next prompt.
import type { Entry, RoomState } from './entries.js';
import { names } from './deliver.js';
import { fit } from './brief.js';
import { list, oneLine } from './text.js';

/** About 400 tokens: what one prompt's room context is held to (R15a). */
export const DIGEST_MAX = 1600;
const LINE_MAX = 240;

export interface DigestOptions {
  readonly code: string;
  /** When the member last looked, and now. */
  readonly since: number;
  readonly now: number;
  /** The entries start after the read place: older ones aren't on this machine (a copy reset to a snapshot). */
  readonly partial?: boolean;
  readonly max?: number;
}
export interface Digest { readonly count: number; readonly line: string; readonly text: string }

interface Work { commits: number; runs: number; failed: number; last?: string }

/** Null when nothing a colleague did is in `entries`. */
export function digest(state: RoomState, entries: readonly Entry[], me: string, o: DigestOptions): Digest | null {
  const forMe: string[] = [], plans: string[] = [], found: string[] = [];
  const tasks = new Map<number, string>();
  const work = new Map<string, Work>();
  const active = new Set<string>();
  for (const e of entries) {
    if (e.from === me && e.kind !== 'decision') continue;
    const who = e.by === 'claude' ? `${e.from}'s Claude` : e.from;
    switch (e.kind) {
      case 'finding': found.push(`${who}: ${e.text}`); break;
      case 'post': (names(e.text, e.to, me) ? forMe : found).push(`${who}${e.to ? ` (to ${e.to})` : ''}: ${e.text}`); break;
      case 'plan': plans.push(`${e.from} shared plan ${e.name} version ${e.version}`); break;
      case 'decision': (wrote(state, e.name, me) ? forMe : plans).push(`plan ${e.name} version ${e.version} was decided: ${
        e.changes.length ? `changes asked by ${list(e.changes)}` : `agreed by ${list(e.agreed)}`}`); break;
      case 'plan_sent': (e.to === me ? forMe : plans).push(`${e.from} sent plan ${e.name} version ${e.version} to ${e.to ?? 'the room'}`); break;
      case 'task': tasks.set(e.task.n, `#${e.task.n} ${e.task.title}: ${e.task.status}${e.task.owner ? ` (${e.task.owner})` : ''}`); break;
      case 'activity': {
        const w = work.get(e.from) ?? { commits: 0, runs: 0, failed: 0 };
        if (e.event === 'test' || e.event === 'build') { w.runs++; if (e.ok === false) { w.failed++; w.last = e.text; } }
        else if (e.event === 'commit' || e.event === 'push') w.commits++;
        work.set(e.from, w);
        break;
      }
      case 'joined': case 'left': case 'plan_ask': case 'plan_answer': case 'plan_accept': case 'invite': case 'admit': case 'kick':
        continue; // the room's state says what they came to
    }
    active.add(e.from);
  }
  const count = forMe.length + plans.length + found.length + tasks.size + [...work.values()].reduce((n, w) => n + w.commits + w.runs, 0);
  if (!count) return null;
  const ago = since(o.now - o.since);
  const lines = [
    `Since you were last here, ${ago} ago: ${count} update${count === 1 ? '' : 's'} in room ${o.code} from ${list([...active])}, most bearing on you first.${
      o.partial ? ' Older ones aren\'t on this machine: the read tool\'s brief has the room as it stands.' : ''}`,
    ...section('For you', [...waiting(state, me), ...forMe.toReversed()]),
    ...section('Plans and decisions', plans.toReversed()),
    ...section('Findings and posts, newest first', found.toReversed()),
    ...section('Tasks now', [...tasks.values()]),
    ...section('Work', [...work].map(([name, w]) => `${name}: ${counts(w)}`)),
  ].map(l => oneLine(l, LINE_MAX));
  return {
    count,
    line: `${count} update${count === 1 ? '' : 's'} in ${o.code} since you were last here, ${ago} ago · /room news`,
    text: fit(lines, o.max ?? DIGEST_MAX),
  };
}

function section(title: string, lines: readonly string[]): string[] {
  return lines.length ? [`${title}:`, ...lines.map(l => `- ${l}`)] : [];
}

/** The plan versions waiting on my answer: the state's, so one asked before I left still shows. */
function waiting(state: RoomState, me: string): string[] {
  return state.plans.flatMap(p => {
    const v = p.versions.at(-1);
    return v && !v.decision && v.asked.includes(me) && !v.answers.some(a => a.name === me) ? [`plan ${p.name} version ${v.version} waits on your answer`] : [];
  });
}

function wrote(state: RoomState, plan: string, me: string): boolean {
  return state.plans.some(p => p.name === plan && p.versions.some(v => v.from === me));
}

function counts(w: Work): string {
  const commits = w.commits ? [`${w.commits} commit${w.commits === 1 ? '' : 's'}`] : [];
  const runs = w.runs ? [`${w.runs} test run${w.runs === 1 ? '' : 's'}${w.failed ? ` (${w.failed} failed, last: ${w.last ?? ''})` : ', all passed'}`] : [];
  return [...commits, ...runs].join(', ');
}

/** `40 minutes`, `5 hours`, `3 days`: how long, in the largest unit that reads plainly. */
export function since(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  const [n, unit] = m < 120 ? [m, 'minute'] : m < 48 * 60 ? [Math.round(m / 60), 'hour'] : [Math.round(m / 1440), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
