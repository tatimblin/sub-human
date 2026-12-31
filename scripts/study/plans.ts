/**
 * plans: what a room's own log says of its plans while two people make one: who stored which version, who was asked,
 * what they answered and what was agreed. People believe one thing and the room may hold another, so both are kept.
 */
import fs from 'node:fs';
import path from 'node:path';
import { jsonl, readText } from '../lib/io.ts';
import { field, list, text } from '../live/transcript.ts';

export const DID = ['stored', 'asked', 'agreed', 'wants changes', 'all agreed', 'closed for changes', 'sent', 'accepted', 'dismissed', 'task'] as const;
/** One line of the log about a plan or a task. `by`: person or claude, where the log says; of a stored version it doesn't. */
export interface Fact { did: (typeof DID)[number], who: string, by: string, plan: string, version: number, said: string }

const LONG = 2500;
const names = (x: unknown): string => list(x).map(text).join(', ');

/** What one log entry says of a plan; null for one that is about something else. `read` gives a stored plan's text. */
export function factOf(e: unknown, read: (hash: string) => string): Fact | null {
  const kind = text(field(e, 'kind')), answer = text(field(e, 'answer')), version = field(e, 'version'), note = text(field(e, 'note'));
  const fact = (did: Fact['did'], said: string): Fact => ({ did, who: text(field(e, 'from')), by: text(field(e, 'by')), plan: text(field(e, 'name')), version: typeof version === 'number' ? version : 0, said });
  if (kind === 'plan') return fact('stored', read(text(field(e, 'hash'))).slice(0, LONG));
  if (kind === 'plan_ask') return fact('asked', names(field(e, 'people')));
  if (kind === 'plan_answer') return fact(answer === 'agree' ? 'agreed' : 'wants changes', note);
  if (kind === 'decision') return list(field(e, 'changes')).length ? fact('closed for changes', names(field(e, 'changes'))) : fact('all agreed', names(field(e, 'agreed')));
  if (kind === 'plan_sent') return fact('sent', [text(field(e, 'to')) || 'the room', note].filter(s => s !== '').join(': '));
  if (kind === 'plan_accept') return fact(answer === 'accept' ? 'accepted' : answer === 'dismiss' ? 'dismissed' : 'wants changes', note);
  if (kind !== 'task') return null;
  const t = field(e, 'task'), owner = text(field(t, 'owner'));
  return { ...fact('task', `${text(field(t, 'title'))} [${text(field(t, 'status'))}${owner === '' ? ', nobody\'s' : `, ${owner}'s`}]`), plan: text(field(field(t, 'plan'), 'name')) };
}

/** Everything the rooms of a home say of plans so far, oldest first; its log is the host's, or the guest's copy of it. */
export function factsIn(home: string): Fact[] {
  const rooms = path.join(home, 'rooms');
  return (fs.existsSync(rooms) ? fs.readdirSync(rooms) : []).flatMap(code => {
    const read = (hash: string): string => (/^[\w-]+$/.test(hash) ? readText(path.join(rooms, code, 'plans', `${hash}.md`)) ?? '' : '');
    return jsonl(path.join(rooms, code, 'log.jsonl')).flatMap(e => { const f = factOf(e, read); return f ? [f] : []; });
  });
}

export const told = (f: Fact): string => {
  const what = f.plan === '' ? '' : ` "${f.plan}"${f.version > 0 ? ` v${f.version}` : ''}`;
  if (f.did === 'stored') return `${f.who} stored plan${what}, which reads:\n${f.said.trim().split('\n').map(l => `    ${l}`).join('\n')}`;
  if (f.did === 'task') return `task${what}: ${f.said}`;
  return `plan${what}: ${f.did === 'all agreed' || f.did === 'closed for changes' ? f.did : `${f.who}${f.by === 'claude' ? '\'s Claude' : ''} ${f.did}`}${f.said === '' ? '' : `, ${f.said}`}`;
};

export interface Tally { plans: number, versions: number, asked: number, changes: number, agreed: string[] }
/** How two people got to a plan, counted; `agreed` names each version everyone asked agreed to, or its recipient took on. */
export function tally(facts: readonly Fact[]): Tally {
  const did = (...d: Fact['did'][]): Fact[] => facts.filter(f => d.includes(f.did));
  return { plans: new Set(did('stored').map(f => f.plan)).size, versions: did('stored').length, asked: did('asked', 'sent').length, changes: did('wants changes').length,
    agreed: did('all agreed', 'accepted').map(f => `${f.plan} v${f.version}`) };
}
