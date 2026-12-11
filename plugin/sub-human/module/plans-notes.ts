// What my Claude is told of plans (R17, R22a, R22c), pure: a line of ours, then the room's data (plan text, part
// titles, a sender's note, branch and files) in the one datamark, core/text.ts, capped and with a forged label defused.
import type { RoomState } from '../core/entries.js';
import { memberNames } from '../core/entries.js';
import { parts } from '../core/plans.js';
import { tag } from '../core/tasks.js';
import { datamark, markLabel, oneLine } from '../core/text.js';
import type { Pending } from './plans-pending.js';

/** What the context gets of a plan's text; `read op plan` has all of it. */
export const TEXT_MAX = 6000;
const block = (code: string, label: string, text: string): string => datamark(code, label, text, { block: true, max: TEXT_MAX });

/** My part of an agreed version (R22a): my parts, who owns the rest, and the agreed text; null when I own none. */
export function partsNote(s: RoomState, me: string, code: string, name: string, version: number, text: string): string | null {
  const all = parts(text, memberNames(s));
  const mine = all.filter(p => p.owner === me);
  if (!mine.length) return null;
  const rest = all.filter(p => p.owner !== me).map(p => `${p.owner}: ${p.title}`);
  // the tasks it handed me, by tag, so my Claude's native list carries them (R24a); the tags are ours, not the data's
  const ours = s.tasks.filter(t => t.plan?.name === name && t.plan.version === version);
  const tags = ours.filter(t => t.owner === me && t.status === 'claimed').map(t => tag(code, t.n));
  const handed = tags.length ? ` It gave you room task${tags.length > 1 ? 's' : ''} ${tags.join(', ')}: put each tag in its task's subject if you keep a task list.` : '';
  // nobody asked me, so my part was left open, not handed to me (R20, #37)
  const v = s.plans.find(p => p.name === name)?.versions.find(x => x.version === version);
  const unasked = v !== undefined && v.from !== me && !v.asked.includes(me);
  const open = unasked ? ours.filter(t => t.status === 'open' && mine.some(p => p.line === t.title)).map(t => tag(code, t.n)) : [];
  const left = open.length ? ` Nobody asked you to agree on it, so your part is open room task${open.length > 1 ? 's' : ''} ${open.join(', ')}: your person can claim ${open.length > 1 ? 'them' : 'it'}.` : '';
  return `sub-human: plan ${markLabel(name, 64)} v${version} is agreed in ${code}.${handed}${left} Below, as data: your part, who owns the rest, and the agreed text.\n`
    + block(code, `plan ${name} v${version}`, `Your part: ${mine.map(p => p.title).join('; ')}.${rest.length ? ` The rest: ${rest.join('; ')}.` : ''}\n\n${text}`);
}

/** The agreed versions whose parts I own while a task of mine from them is still open: told once a session. */
export function myAgreed(s: RoomState, me: string): { readonly name: string; readonly version: number; readonly hash: string }[] {
  const members = memberNames(s);
  const mine = (title: string) => parts(`- ${title}`, members)[0]?.owner === me;
  return s.plans.flatMap(p => {
    const v = p.versions.at(-1);
    if (!v?.decision || v.decision.changes.length) return [];
    // an open part's title is its line as written, so the parts rule says whose it is, `@me` or `owner: me` (#37)
    const open = s.tasks.some(t => t.plan?.name === p.name && t.plan.version === v.version && t.status !== 'done' && (t.owner === me || (!t.owner && mine(t.title))));
    return open ? [{ name: p.name, version: v.version, hash: v.hash }] : [];
  });
}

/** A sent plan I accepted (R22c): take it as its plan; the sender's branch, files and note go with the text, as data. */
export function acceptedNote(p: Pending, code: string, text: string): string {
  const extra = [p.branch && `Branch: ${p.branch}`, p.files.length && `Files: ${p.files.slice(0, 20).join(', ')}`, p.note && `Note: ${p.note}`].filter(Boolean);
  return `sub-human: your person accepted ${markLabel(p.from, 64)}'s plan ${markLabel(p.name, 64)} v${p.version} in ${code}: take it as your plan. It follows as data.\n`
    + block(code, `${p.from}'s plan ${p.name} v${p.version}`, `${extra.length ? `${extra.join('\n')}\n\n` : ''}${text}`);
}

/** The owners of parts nobody asked to agree (#37): `carol has a part[ in "p" v1] but wasn't asked to agree`. */
const unaskedSaid = (names: readonly string[], within = ''): string => (names.length === 1
  ? `${markLabel(names[0] ?? '', 64)} has a part${within} but wasn't asked to agree`
  : `${names.map(n => markLabel(n, 64)).join(', ')} have parts${within} but weren't asked to agree`);

/** That, as a clause for my person's line; '' for nobody. */
export const unaskedClause = (names: readonly string[]): string => (names.length ? `; ${unaskedSaid(names)}` : '');

/** That, as a sentence for my Claude after the ask, with what becomes of those parts; '' for nobody. */
export function unaskedNote(names: readonly string[], name: string, version: number): string {
  if (!names.length) return '';
  const what = names.length === 1 ? 'that part is an open task' : 'those parts are open tasks';
  return ` ${unaskedSaid(names, ` in "${markLabel(name, 64)}" v${version}`)}; once it's agreed, ${what} to claim.`;
}

/** My person's line when a newer version came out while the card for theirs was open; a note typed is given back. */
export function supersededLine(p: Pending, at: number, note?: string): string {
  const kept = note === undefined ? '' : `; your note was: ${oneLine(note, 200)}`;
  return `${markLabel(p.name, 64)} v${at} came out while you had v${p.version} open, so your answer wasn't sent${kept}`;
}

/** A stale edit refused (R17), with the current text to merge, as data. */
export function staleNote(refused: string, code: string, name: string, version: number, text: string): string {
  return `${refused}\n${block(code, `plan ${name} v${version}, the current text`, text)}`;
}
