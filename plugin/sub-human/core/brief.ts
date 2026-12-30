// brief: RoomState → the catch-up text (R16), for `read brief`. Deterministic and bounded: each line is clipped, and
// sections come in order of use (who is doing what, here or away, plans, tasks, then recent updates, newest first), so
// a cut drops the oldest updates first. The text is content about the room; framing it as data is the caller's job.
import type { Member, Plan, PlanVersion, RoomState, SentPlan, Task, Update } from './entries.js';
import { list, oneLine } from './text.js';
import { isHere, standing } from './entries.js';
import { credit, creditLine } from './plans.js';

export const BRIEF_MAX = 4000;
const LINE_MAX = 240;

export interface BriefOptions { readonly code: string; readonly maxChars?: number }

export function brief(state: RoomState, { code, maxChars = BRIEF_MAX }: BriefOptions): string {
  const here = state.members.filter(isHere);
  const away = state.members.filter(m => !isHere(m) && !m.kicked && m.machine !== undefined);
  const plans = state.plans.map(p => planLine(state, p));
  const sent = state.sent.map(sentLine);
  const tasks = state.tasks.filter(t => t.status !== 'done').map(taskLine);
  const recent = state.recent.toReversed().map(updateLine);
  const lines = [
    `Room ${code}, at update ${state.seq}.`,
    ...section('Members here', here.map(memberLine), 'nobody'),
    ...(away.length ? section('Members away', away.map(memberLine), '') : []),
    ...section('Plans', [...plans, ...sent], 'none'),
    ...section('Open tasks', tasks, 'none'),
    ...section('Recent updates, newest first', recent, 'none'),
  ].map(l => oneLine(l, LINE_MAX)); // every field is a colleague's: escapes, bidi and a forged `[room` label come out
  return fit(lines, maxChars);
}

function section(title: string, lines: readonly string[], empty: string): string[] {
  return lines.length ? [`${title}:`, ...lines.map(l => `- ${l}`)] : [`${title}: ${empty}.`];
}

function memberLine(m: Member): string {
  const p = m.presence;
  const state = !p ? '' : !isHere(m) ? ` (away since ${new Date(p.at).toISOString().slice(0, 16).replace('T', ' ')} UTC)`
    : ` (${p.state}${p.waiting ? ', waiting on a permission prompt' : ''})`;
  const repo = m.focus?.repo ?? m.repo;
  const branch = m.focus?.branch ?? m.branch;
  const where = repo ? ` in ${repo}${branch ? ` on ${branch}` : ''}` : '';
  const focus = m.focus ? `: ${m.focus.text}` : '';
  const files = m.activity?.files.length ? `. Edited ${list(m.activity.files, 5)}` : '';
  return `${m.name}${state}${where}${focus}${files}`;
}

function planLine(s: RoomState, p: Plan): string {
  const v = p.versions.at(-1);
  return v ? `${p.name} version ${v.version} by ${creditLine(credit(p, v.version))}${p.scope === 'personal' ? ' (personal)' : ''}: ${standingText(s, v)}` : p.name;
}

function standingText(s: RoomState, v: PlanVersion): string {
  const at = standing(s, v);
  switch (at.kind) {
    case 'agreed': return `agreed by ${list(at.agreed)}`;
    case 'changes': return `changes asked by ${list(at.changes)}${at.agreed.length ? `; agreed by ${list(at.agreed)}` : ''}`;
    case 'unasked': return 'no agreement asked';
    case 'open': {
      const answered = v.answers.map(a => (a.answer === 'agree' ? `${a.name} agreed` : `${a.name} asked for changes`));
      return [...answered, ...(at.waiting.length ? [`waiting on ${list(at.waiting)}`] : [])].join('; ') || 'nobody left to answer';
    }
  }
}

function sentLine(p: SentPlan): string {
  const answers = p.answers.map(a => `${a.name} ${a.answer === 'accept' ? 'accepted' : a.answer === 'dismiss' ? 'dismissed' : 'asked for changes'}`);
  return `${p.name} version ${p.version} sent by ${p.from} to ${p.to ?? 'the room'}${answers.length ? `: ${answers.join('; ')}` : ''}`;
}

function taskLine(t: Task): string {
  const who = t.owner ? `claimed by ${t.owner}` : 'open';
  const blocked = t.blockedBy.length ? `, blocked by ${t.blockedBy.map(n => `#${n}`).join(', ')}` : '';
  return `#${t.n} ${t.title}: ${who}${blocked}`;
}

function updateLine(u: Update): string {
  const author = u.by === 'claude' ? `${u.from}'s Claude` : u.from;
  switch (u.kind) {
    case 'finding': return `${author}: ${u.text}`;
    case 'post': return `${author}${u.to ? ` (to ${u.to})` : ''}: ${u.text}`;
    case 'activity': return `${author}: ${u.text}${u.ok === undefined ? '' : u.ok ? ' (passed)' : ' (failed)'}`;
  }
}

/** Whole lines up to the bound, then `… N more lines` if that fits too; never longer than `max`. */
export function fit(lines: readonly string[], max: number): string {
  const all = lines.join('\n');
  if (all.length <= max) return all;
  // keep[n]: the length of the first n lines with a newline after each, so each try costs one sum, not a join
  const keep = [0];
  for (const l of lines) keep.push((keep.at(-1) ?? 0) + l.length + 1);
  for (let n = lines.length - 1; n >= 0; n--) {
    const more = `… ${lines.length - n} more lines`;
    if ((keep[n] ?? 0) + more.length <= max) return [...lines.slice(0, n), more].join('\n');
  }
  return '';
}
