// plans: the author's side (ARCHITECTURE §7 "Group plan" steps 1–2, "Sent plan"). A plan is written in plan mode as
// ever; at approval (ExitPlanMode's result) the person is asked once: keep it, make it a room plan, or send it (R18).
// The next version of a room plan this session stored asks nothing and is drawn in one line; a session with nobody to
// answer (`-p`) shares nothing.
// A room plan is stored with `plan edit` and the people the person picks are asked with `plan ask`; a sent plan is
// stored as theirs and sent with their branch, the files they touched and a note. The approval is passed on as it came:
// no plan file is written and no mode is changed (R19). Claude's `plan` tool is answered here too (§6).
// plans-cards.ts says what each card asks and what an answer means; plans-review.ts is the reviewer's side.
import type { On } from 'claude-code';
import * as v from '../vendor/valibot.mjs';
import { readAnswer } from '../core/api.js';
import { markLabel, why } from '../core/text.js';
import type { PlanAct } from '../core/api.js';
import { versionOf } from '../core/entries.js';
import { askerTag } from '../core/deliver.js';
import { sha256 } from '../core/hash.js';
import { latestVersion, sentFiles, unaskedIn } from '../core/plans.js';
import type { Result } from '../core/result.js';
import { err, ok } from '../core/result.js';
import { secretIn } from '../core/secrets.js';
import { blobFile } from '../home.js';
import { request } from './bridge.js';
import type { Card } from './plans-cards.js';
import type { Revision } from './plans-cards.js';
import { DONT, SEND, approval, choice, freeName, recipients, recipientsCard, reviewers, reviewersCard, sendCard } from './plans-cards.js';
import { staleNote, unaskedClause, unaskedNote } from './plans-notes.js';
import { planSession, registerReview } from './plans-review.js';
import type { InRoom } from './session.js';
import { session } from './session.js';
import { toolName } from './tools.js';

const Approved = v.looseObject({ plan: v.pipe(v.string(), v.minLength(1)), filePath: v.optional(v.string()), isAgent: v.optional(v.boolean()) });
const Save = v.looseObject({ op: v.literal('edit') });
const name = v.pipe(v.string(), v.minLength(1));
const version = v.pipe(v.number(), v.integer(), v.minValue(1));
const PlanInput = v.variant('op', [
  v.object({ op: v.literal('edit'), name, base: v.pipe(v.number(), v.integer(), v.minValue(0)), text: v.pipe(v.string(), v.minLength(1)) }),
  v.object({ op: v.literal('ask'), name, version, people: v.array(v.string()) }),
  v.object({ op: v.literal('send'), name, to: v.optional(v.string()), note: v.optional(v.string()) }),
]);

/** What Claude's `plan` tool asks the daemon for. */
export type ToolPlan = { readonly op: 'plan'; readonly code: string; readonly from: string } & Extract<PlanAct, { act: 'edit' | 'ask' | 'send' }>;

/** The daemon call a `plan` tool call asks for, or why nothing was done. A send gains the branch and files in the hook. */
export function planCall(input: unknown, room: InRoom): Result<ToolPlan> {
  const i = v.safeParse(PlanInput, input);
  if (!i.success) return err('Nothing was done: plan takes op edit {name, base, text}, ask {name, version, people} or send {name, to?, note?}.');
  const writer = { op: 'plan', code: room.code, from: room.name } as const;
  const o = i.output;
  switch (o.op) {
    case 'edit': {
      const rule = secretIn(o.text);
      if (rule) return err(`Plan ${o.name} was not stored: its text looks like it holds a secret (${rule}). Store it without the secret.`);
      return ok({ ...writer, act: 'edit', name: o.name, base: o.base, text: o.text });
    }
    case 'ask': return ok({ ...writer, act: 'ask', name: o.name, version: o.version, people: o.people, by: 'claude' });
    case 'send': return ok({ ...writer, act: 'send', name: o.name, ...(o.to !== undefined && { to: o.to }), ...(o.note?.trim() && { note: o.note }), by: 'claude' });
  }
}

export function registerPlans(on: On): void {
  registerReview(on);
  // `$.ui.ask` takes labels only: a card's lines under its options are added to the dialog's own call, by its question
  const cardLines = new Map<string, Readonly<Record<string, string>>>();
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e, next) => {
    const lines = cardLines.get(e.questions[0]?.question ?? '');
    if (!lines) return next(e);
    return next({ ...e, questions: e.questions.map(q => ({ ...q, options: q.options.map(o => ({ ...o, description: lines[o.label] ?? o.description })) })) });
  });
  on('tool.call', { tool: 'ExitPlanMode' }, async ($, e, next) => {
    const r = await next(e);
    const room = session.room;
    const s = session.state;
    const got = v.safeParse(Approved, r.result);
    if (!room || !s || !planSession.interactive || e.agentId !== undefined || r.result === undefined || r.isError || !got.success || got.output.isAgent) return r;
    const text = got.output.plan;
    const file = got.output.filePath ?? '';
    const plan = async (act: PlanAct) => {
      const q = request({ op: 'plan', code: room.code, from: room.name, ...act }, room.home);
      const a = await $.http.fetch(q.url, q).then(x => readAnswer('plan', x), (x: unknown) => err(why(x)));
      const no = !a.ok ? a.error : 'refused' in a.value ? a.value.refused : '';
      if (no) $.ui.log(`couldn't share your plan with ${room.code}: ${no}`);
      return a.ok && 'seq' in a.value ? ok(a.value.latest?.version ?? 0) : err(no);
    };
    // my person's asks carry this session's tag, so this session alone waits on them, after a restart too (R21a)
    const asker = await askerTag(await $.session.id());
    const askFor = async (name: string, version: number, people: readonly string[]): Promise<boolean> => {
      if (!people.length || !(await plan({ act: 'ask', name, version, people, by: 'person', asker })).ok) return false;
      session.waiting = [...session.waiting, { name, version }];
      return true;
    };
    const ask = (c: Card) => {
      if (c.lines) cardLines.set(c.question, c.lines);
      return $.ui.ask(c.question, { options: c.options, header: 'Plan', ...(c.multiSelect && { multiSelect: true }) }).catch(() => null).finally(() => cardLines.delete(c.question));
    };
    const told = (line: string) => ({ ...r, context: [...(r.context ?? []), `sub-human: ${line}`] });
    // a room plan with people asked to agree waits for their answer (R21a); the approval result itself is untouched
    // and an owner of a part nobody asked is named, since their part only becomes an open task (#37)
    const left = (people: readonly string[]) => unaskedIn(s, text, people, room.name);
    const shared = (as: string, at: number, people: readonly string[], asked: boolean) => told(`this approved plan is room plan "${markLabel(as, 64)}" v${at} in ${room.code}.${asked
      ? ` Plan "${markLabel(as, 64)}" v${at} is out for agreement with ${people.map(p => markLabel(p, 64)).join(', ')}. Don't start building it until it's decided; you'll be told.${unaskedNote(left(people), as, at)}` : ''}`);
    // a next version of a room plan, asked of the same people again; `drawn` when no card asked for it
    const revise = async (rev: Revision, drawn: boolean) => {
      const at = await plan({ act: 'edit', name: rev.name, base: rev.base, text });
      if (!at.ok) return r;
      session.plans.stored.set(rev.name, file);
      const asked = await askFor(rev.name, at.value, rev.people);
      const again = asked ? `; asked ${rev.people.join(', ')} again` : '';
      if (drawn) {
        $.ui.log(`shared as "${rev.name}" v${at.value}${again}${asked ? unaskedClause(left(rev.people)) : ''}`);
        session.drawn++; // within the lines a prompt's turn may draw (R41)
      }
      return shared(rev.name, at.value, rev.people, asked);
    };
    const a = approval(s, room.name, text, file, session.plans.stored);
    if (a.kind === 'revision') return revise(a.revision, true);
    const c = choice(await ask(a.card), a, s, room.name, room.code);
    if (c.kind === 'keep') {
      if (c.line) $.ui.log(c.line);
      return r;
    }
    if (c.kind === 'revise' && a.revision) return revise(a.revision, false);
    if (c.kind === 'send') {
      const card = c.to ? null : recipientsCard(s, room.name, a.name);
      const got = card ? recipients(await ask(card), s, room.name, room.code) : { kind: 'send' as const, to: c.to ?? [] };
      if (got.kind === 'keep') {
        if (got.line) $.ui.log(got.line);
        return r;
      }
      const to = got.to ?? [];
      const label = to.length ? to.join(', ') : 'the room';
      const picked = await ask(sendCard(a.name, label));
      if (picked === null || picked === DONT) return r;
      const again = file ? [...session.plans.stored].find(([, f]) => f === file)?.[0] : undefined;
      const { name: as, base } = freeName(s, a.name, room.name, 'personal', again);
      const latest = latestVersion(s, as);
      const at = latest?.hash === await sha256(text) ? ok(latest.version) : await plan({ act: 'edit', name: as, base, text, scope: 'personal' });
      if (!at.ok) return r;
      session.plans.stored.set(as, file);
      const branch = (await $.vcs.detect({ path: room.root }).catch(() => null))?.branch;
      const note = picked === SEND ? '' : picked.trim();
      const files = sentFiles(text, session.mine?.files ?? [], room.ignore);
      let sent = true;
      for (const one of to.length ? to : [undefined]) {
        const r1 = await plan({ act: 'send', name: as, version: at.value, files, by: 'person', ...(one !== undefined && { to: one }), ...(note && { note }), ...(branch && { branch }) });
        sent &&= r1.ok;
      }
      return sent ? told(`your person sent this plan to ${label} in ${room.code} as ${as} v${at.value}.`) : r;
    }
    const { name: as, base } = freeName(s, a.name, room.name, 'group');
    const at = await plan({ act: 'edit', name: as, base, text, scope: 'group' });
    if (!at.ok) return r;
    session.plans.stored.set(as, file);
    const card = reviewersCard(s, room.name, as, at.value, text);
    const people = card ? reviewers(await ask(card), s, room.name) : [];
    const asked = await askFor(as, at.value, people);
    return shared(as, at.value, people, asked);
  });

  on('tool.run', { tool: toolName('plan') }, async ($, e) => {
    // a save that didn't happen is an answer, never a red error (R19); other refusals deny, as share's do
    const refuse = (text: string) => (v.is(Save, e) ? { result: text } : { deny: text });
    const room = session.room;
    if (!room) return refuse('This session is in no room; nothing was done. Your person can join one with /room.');
    const c = planCall(e, room);
    if (!c.ok) return refuse(c.error);
    const send = c.value.act === 'send';
    const branch = send ? (await $.vcs.detect({ path: room.root }).catch(() => null))?.branch : null;
    const latest = send && session.state ? latestVersion(session.state, c.value.name) : null;
    const text = latest ? (await $.fs.read(blobFile(room.dir, latest.hash)).catch(() => null)) ?? '' : '';
    const req = c.value.act === 'send' ? { ...c.value, files: sentFiles(text, session.mine?.files ?? [], room.ignore), ...(branch && { branch }) } : c.value;
    const q = request(req, room.home);
    const a = await $.http.fetch(q.url, q).then(x => readAnswer('plan', x), (x: unknown) => err(why(x)));
    if (!a.ok) return refuse(`Nothing was done in ${room.code}: ${a.error}`);
    if ('refused' in a.value) { // a stale edit, answered with the current text so the Claude can merge (R17)
      const at = a.value.latest;
      const text = at && await $.fs.read(blobFile(room.dir, at.hash)).catch(() => null);
      return { result: text ? staleNote(a.value.refused, room.code, req.name, at.version, text) : a.value.refused };
    }
    const n = a.value.latest?.version ?? 0;
    switch (req.act) {
      case 'edit':
        if (!session.plans.stored.has(req.name)) session.plans.stored.set(req.name, '');
        return { result: `Stored plan ${req.name} v${n} in ${room.code}.` };
      case 'ask': { // the plan-mode path's note too: an owner nobody asked only gets an open task (#37)
        const s = session.state;
        const at = a.value.latest?.version === req.version ? a.value.latest : s?.plans.find(p => p.name === req.name)?.versions.find(x => x.version === req.version);
        const asked = at ? (await $.fs.read(blobFile(room.dir, at.hash)).catch(() => null)) ?? '' : '';
        const left = s ? unaskedIn(s, asked, req.people, room.name) : [];
        const by = s ? versionOf(s, req.name, req.version)?.from : undefined; // its writer isn't asked
        return { result: `Asked ${req.people.filter(p => p !== by).join(', ')} to agree on ${req.name} v${req.version}; each answers in their own session.${unaskedNote(left, req.name, req.version)}` };
      }
      case 'send': return { result: `Sent plan ${req.name} v${n} to ${req.to ?? 'the room'}.` };
    }
  });
}
