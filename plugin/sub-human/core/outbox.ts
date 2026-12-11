/**
 * core/outbox.ts: a member's writes to a room hosted elsewhere, kept on their machine until its host takes them (R32).
 * What is kept: an append, a task act, a plan answer or acceptance, a Claude's message (R6); an edit, ask or send waits for nothing, since what
 * comes next needs the version it makes. They go in order, one at a time, under their ids (R36). The host's refusal
 * for good ends one, and so does a week away; a refusal for now (too many writes, no answer) tries it again later,
 * still first. Its author is told one line about a write that ended without landing, once.
 */
import type { Request, RoomRequest } from './api.js';
import { oneLine } from './text.js';

/** How long a write waits for its host, and how its tries back off. */
export const KEEP_MS: number = 7 * 24 * 3600_000;
export const RETRY_MS = 2000;
export const RETRY_MAX_MS: number = 5 * 60_000;

type Plan = Extract<RoomRequest, { op: 'plan' }>;
export type Keepable = Extract<RoomRequest, { op: 'append' | 'task' | 'message' }> | Extract<Plan, { act: 'answer' | 'accept' }>;
export interface Kept { readonly id: string; readonly at: number; readonly req: Keepable }
/** A kept write that ended without landing, and why. */
export interface Ended { readonly kept: Kept; readonly why: string }

export function keepable(req: Request): req is Keepable {
  return req.op === 'append' || req.op === 'task' || req.op === 'message' || (req.op === 'plan' && (req.act === 'answer' || req.act === 'accept'));
}

/** The next try's delay: doubling from RETRY_MS, at most RETRY_MAX_MS, jittered by `r` in [0, 1) down to half. */
export const retryIn = (tries: number, r: number): number =>
  Math.round(Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** Math.min(tries, 20)) * (0.5 + r / 2));

/** What the write was, for its author: "your claim on task #3". */
export function what(req: Keepable): string {
  switch (req.op) {
    case 'append': return req.draft.kind === 'post' ? 'your post' : req.draft.kind === 'finding' ? 'your finding' : 'a record of your work';
    case 'task':
      if (req.act === 'add') return `your task "${oneLine(req.title, 60)}"`;
      return req.act === 'done' ? `your marking task #${req.n} done` : req.act === 'claim' ? `your claim on task #${req.n}` : `your release of task #${req.n}`;
    case 'plan': return `your answer on plan "${oneLine(req.name, 60)}" version ${req.version}`;
    case 'message': return `your Claude's message to ${oneLine(req.to, 60)}`;
  }
}

/** The one line about writes that ended without landing; null for none. A record of work is never worth a line. */
export function endedLine(ended: readonly Ended[], code: string): string | null {
  const told = ended.filter(e => !(e.kept.req.op === 'append' && e.kept.req.draft.kind === 'activity'));
  const [first] = told;
  if (!first) return null;
  const one = `${what(first.kept.req)} in ${code} wasn't kept: ${oneLine(first.why, 200)}`;
  return told.length === 1 ? one : `${told.length} things you did in ${code} while its host was away weren't kept; the first, ${one}`;
}
