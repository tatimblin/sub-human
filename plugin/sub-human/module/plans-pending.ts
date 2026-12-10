// A plan waiting on my answer (R21, R22c), pure: which one comes next, what changed since the version I last saw, and
// the plan pane's lines. plans-review.ts asks the cards (plans-cards.ts) and shows the pane. The one module-side use of
// the vendored diff, so `claude plugin validate` type-checks that import.
import type { RoomState } from '../core/entries.js';
import type { Credit } from '../core/plans.js';
import { credit, creditLine, parts, unasked } from '../core/plans.js';
import { oneLine } from '../core/text.js';
import { createPatch } from '../vendor/diff/index.js';

/** A plan waiting on my answer: a version I was asked to agree on, or a plan sent to me or the room. */
export interface Pending {
  readonly kind: 'review' | 'sent';
  readonly key: string;
  readonly name: string;
  readonly version: number;
  readonly from: string;
  readonly hash: string;
  /** The version I last saw (authored, was asked on or answered), to summarize and diff against. */
  readonly before?: { readonly version: number; readonly hash: string };
  readonly note?: string;
  readonly branch?: string;
  readonly files: readonly string[];
  /** Who wrote this version, asked for its changes and was asked to agree (R21, #37), and the members who may own a part. */
  readonly credit: Credit;
  readonly members: readonly string[];
}

/** Every plan waiting on my answer, reviews first, in the room's order. */
export function pending(s: RoomState, me: string): Pending[] {
  const out: Pending[] = [];
  const members = s.members.filter(m => !m.kicked).map(m => m.name);
  for (const p of s.plans) {
    const v = p.versions.at(-1);
    if (!v || v.decision || v.from === me || !v.asked.includes(me) || v.answers.some(a => a.name === me)) continue;
    const seen = p.versions.filter(x => x.version < v.version && (x.from === me || x.asked.includes(me))).at(-1);
    out.push({ kind: 'review', key: `review:${p.name}:${v.version}`, name: p.name, version: v.version, from: v.from, hash: v.hash, files: [], credit: credit(p, v.version), members, ...(seen && { before: { version: seen.version, hash: seen.hash } }) });
  }
  for (const x of s.sent) {
    const plan = s.plans.find(p => p.name === x.name);
    const v = plan?.versions.find(y => y.version === x.version);
    // a sent version I was asked to agree on is the review's card, not a second one (R22d)
    if (x.from === me || (x.to ?? me) !== me || x.answers.some(a => a.name === me) || !plan || !v || v.asked.includes(me)) continue;
    out.push({ kind: 'sent', key: `sent:${x.from}:${x.name}:${x.version}`, name: x.name, version: x.version, from: x.from, hash: v.hash, files: x.files, credit: credit(plan, x.version), members, ...(x.note && { note: x.note }), ...(x.branch && { branch: x.branch }) });
  }
  return out;
}

export function nextPending(s: RoomState, me: string, skip: ReadonlySet<string>): Pending | null {
  return pending(s, me).find(p => !skip.has(p.key)) ?? null;
}

/** A unified diff of plan `name` from `before` to `after`, without the file header lines. */
export function planDiff(name: string, before: string, after: string): string {
  return createPatch(name, before, after).split('\n').slice(4).join('\n');
}

/** What changed since the version I last saw, in a few words. */
export function summary(p: Pending, before: string | null, after: string): string {
  if (before === null) return `${after.split('\n').filter(l => l.trim()).length} lines, new to you`;
  const diff = planDiff(p.name, before, after).split('\n');
  const added = diff.filter(l => l.startsWith('+')).map(l => l.slice(1));
  const removed = diff.filter(l => l.startsWith('-')).length;
  if (!added.length && !removed) return `no change since v${p.before?.version ?? 0}`;
  const first = added.find(l => l.trim());
  return `since v${p.before?.version ?? 0}: ${added.length} line${added.length === 1 ? '' : 's'} added, ${removed} removed${first ? `, first "${oneLine(first, 80)}"` : ''}`;
}

/** Who owns a part of the text, and who has none though asked to agree; null when the plan gives nobody a part. */
export function partsOf(p: Pending, text: string, me: string): { readonly lines: readonly string[]; readonly mine: readonly string[] } | null {
  const owned = parts(text, p.members);
  if (!owned.length) return null;
  const left = p.kind === 'review' ? unasked(owned, p.credit.asked, p.from) : [];
  const lines = [...new Set(owned.map(x => x.owner))].map(o => `${o} (${owned.filter(x => x.owner === o).map(x => x.title).join('; ')})${left.includes(o) ? ', not asked to agree' : ''}`);
  return { lines, mine: owned.filter(x => x.owner === me).map(x => x.title) };
}

/** The pane's lines: which version and who is behind it, the diff since the version I last saw, then the whole text. */
export function paneLines(p: Pending, before: string | null, after: string): string[] {
  const owned = partsOf(p, after, '');
  const head = [
    `Plan ${p.name} v${p.version} by ${creditLine(p.credit, 8)}`,
    ...(owned ? [`Parts: ${owned.lines.join('; ')}`] : []),
    ...(p.credit.asked.length ? [`Asked to agree: ${p.credit.asked.join(', ')}`] : []),
  ];
  const diff = before === null ? ['New to you: no earlier version to compare.'] : [`Changes since v${p.before?.version ?? 0}:`, ...planDiff(p.name, before, after).split('\n').filter(l => l)];
  return [...head, '', ...diff, '', 'The full plan:', ...after.split('\n')];
}

/** The plan's newer version, out since the card for this one was drawn: an answer on this one isn't sent. Null if none. */
export function superseded(s: RoomState, p: Pending): number | null {
  const at = p.kind === 'review' ? s.plans.find(x => x.name === p.name)?.versions.at(-1)?.version ?? 0 : 0;
  return at > p.version ? at : null;
}
