// plans.ts and plans-review.ts (R17–R22c): the question at plan approval and each of its answers, the review card and
// each of its answers, the full plan in a scrollable pane one choice away, a sent plan accepted, Claude's `plan` tool
// with its compare-and-swap, and R19's three properties on every flow (no file written, no mode changed, no copy that
// fits only code).
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { expect, mock, test } from 'claude-code/testing'
import * as v from '../vendor/valibot.mjs'
import type { PlanWorld } from '../test/support/plan-cards.js'
import { EXIT, PANE, PLAN_FILE, TURN, planWorld, typed } from '../test/support/plan-cards.js'
import { END, SESSION, START, seedRoom, slash } from '../test/support/seed-room.js'
import type { Room } from '../test/support/seed-room.js'
import { PLAN_PANE } from './plans-review.js'
import { toolName } from './tools.js'

const PAGING = '# Cursor paging\n\n## Store (owner: alice)\n- `listTasks(cursor)` returns `{items, next}`\n\n## Handler @bob\n- passes `next` on as `?cursor=`\n'
const Line = v.looseObject({ kind: v.string() })
const entries = (room: Room, kind: string) => room.store.room.lines.map(l => v.parse(Line, JSON.parse(l))).filter(e => e.kind === kind)
const planTool = (args: Record<string, unknown>) => ({ tool: toolName('plan'), tool_use_id: 'toolu_plan', ...args })

/**
 * R19: nothing written (the person's plan file least of all), no mode or config changed, no copy that fits only code,
 * and no pane opened unless the person picked Read the full plan.
 */
function untouched(w: PlanWorld, o: { pane?: true } = {}): void {
  if (!o.pane) expect(w.opened).toEqual([])
  expect(w.writes).toEqual([])
  expect(w.writes).not.toContain(PLAN_FILE)
  expect(w.configs).toEqual([])
  expect(w.tools.filter(t => t !== 'AskUserQuestion')).toEqual([])
  expect(w.asked.map(c => c.question).join('\n')).not.toMatch(/ready to code|error/i)
}

async function inRoom($: Engine, on: On, o: { others?: string[]; world?: Parameters<typeof planWorld>[1]; interactive?: false } = {}) {
  const clock = mock.clock(on)
  const w = planWorld(on, o.world)
  const room = await seedRoom(on, { me: 'alice', others: o.others ?? ['bob'], now: clock.now })
  const start = async () => {
    const before = room.polls
    await $.session.start({ ...START, isInteractive: o.interactive ?? true })
    await room.settled(clock, before)
  }
  return { clock, w, room, start }
}

test('at approval the person is asked once, Share this plan?: no, get agreement, or send it, each with its line; No shares nothing (R18, R19)', async ($, on) => {
  const { w, room, start } = await inRoom($, on)
  await start()
  w.plan = PAGING
  w.answer('No')
  const r = await $.tool.call(EXIT.input)
  expect(w.asked).toEqual([{
    question: 'Share this plan?',
    options: ['No', 'Get agreement', 'Send to the room'], multiSelect: false,
  }])
  // each option's line under it, put on the dialog's own call (ui.ask takes labels only)
  expect(w.described).toEqual([['keep it local', 'share for input and approval', 'share without waiting on approval']])
  expect(r.context ?? []).toEqual([])
  expect(room.requests.filter(q => q.op === 'plan')).toEqual([])
  untouched(w)
  await $.session.end(END)
})

test('a room plan is stored, the people picked are asked, and the approval reaches Claude unchanged', async ($, on) => {
  const { w, room, start } = await inRoom($, on, { others: ['bob', 'carol'] })
  await start()
  w.plan = PAGING
  w.answer('Get agreement', 'bob, carol')
  const r = await $.tool.call(EXIT.input)
  expect(w.asked[1]).toEqual({ question: 'Who should agree on cursor-paging v1? Pick them, or type names under Other.', options: ['bob', 'carol', 'Nobody yet'], multiSelect: true })
  expect(entries(room, 'plan')).toMatchObject([{ from: 'alice', name: 'cursor-paging', version: 1, base: 0, scope: 'group' }])
  expect(entries(room, 'plan_ask')).toMatchObject([{ from: 'alice', name: 'cursor-paging', version: 1, people: ['bob', 'carol'] }])
  expect(r.result).toEqual({ plan: PAGING, filePath: PLAN_FILE, isAgent: false })
  expect(r.isError).toBeUndefined()
  // people asked: Claude waits for their answer, told in one context line beside the approval (R21a)
  expect(r.context).toEqual([`sub-human: this approved plan is room plan "cursor-paging" v1 in ${room.code}. Plan "cursor-paging" v1 is out for agreement with bob, carol. Don't start building it until it's decided; you'll be told.`])
  untouched(w)
  await $.session.end(END)
})

test('who should agree puts the plan\'s owners first with their part under them; an owner left out is named to my Claude, and on a next version to me (R21, #37)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on, { others: ['carol', 'dee', 'eve', 'bob'] })
  await start()
  w.plan = PAGING // bob owns the Handler, past three members in the room's order
  w.answer('Get agreement', 'carol')
  const r = await $.tool.call(EXIT.input)
  expect(w.asked[1]?.options).toEqual(['bob', 'carol', 'dee', 'Nobody yet'])
  expect(w.described[1]).toEqual(['has a part: Handler', '', '', ''])
  expect(entries(room, 'plan_ask')).toMatchObject([{ people: ['carol'] }])
  expect(r.context).toEqual([`sub-human: this approved plan is room plan "cursor-paging" v1 in ${room.code}. Plan "cursor-paging" v1 is out for agreement with carol. Don't start building it until it's decided; you'll be told. bob has a part in "cursor-paging" v1 but wasn't asked to agree; once it's agreed, that part is an open task to claim.`])
  // the next version asks the same people with no card: my person's one line says who is still left out
  await room.poll(clock)
  w.plan = `${PAGING}- and a test\n`
  await $.tool.call(EXIT.input)
  expect(w.asked).toHaveLength(2)
  expect(room.logs).toContain('shared as "cursor-paging" v2; asked carol again; bob has a part but wasn\'t asked to agree')
  untouched(w)
  await $.session.end(END)
})

test('only the session whose person asked waits: its wait survives a restart; an ask made elsewhere wakes nothing here (R21a)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on, { others: ['bob', 'carol'] })
  await start()
  w.plan = PAGING
  w.answer('Get agreement', 'bob')
  await $.tool.call(EXIT.input)
  // my person's ask from another session of mine (its own tag)
  await room.as('alice').planAct({ act: 'edit', name: 'errors', base: 0, text: '# Errors\n', scope: 'group' })
  await room.as('alice').planAct({ act: 'ask', name: 'errors', version: 1, people: ['carol'], by: 'person', asker: 'another-session' })
  await $.session.end(END)
  await start() // a restart: the module's memory is gone, the log is not
  await room.as('carol').planAct({ act: 'answer', name: 'errors', version: 1, answer: 'agree' })
  await room.as('bob').planAct({ act: 'answer', name: 'cursor-paging', version: 1, answer: 'agree' })
  await room.poll(clock)
  await room.poll(clock)
  expect(room.submitted.map(x => x.text.split('\n')[0])).toEqual([expect.stringMatching(/^sub-human: plan "cursor-paging" v1 is agreed/)])
  await $.session.end(END)
})

test('an agree that leaves someone to answer is one line naming them; the one that decides draws only the decision, which the wake doesn\'t repeat', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on, { others: ['bob', 'carol'] })
  await start()
  w.plan = PAGING
  w.answer('Get agreement', 'bob, carol')
  await $.tool.call(EXIT.input)
  const before = room.logs.length
  await room.as('bob').planAct({ act: 'answer', name: 'cursor-paging', version: 1, answer: 'agree' })
  await room.poll(clock)
  expect(room.logs.slice(before)).toEqual(['bob agreed to plan "cursor-paging" version 1; waiting on carol.'])
  await room.as('carol').planAct({ act: 'answer', name: 'cursor-paging', version: 1, answer: 'agree' })
  await room.poll(clock)
  await room.poll(clock)
  // the agreed plan's tasks draw lines of their own (split.test.ts); of the agreement, one line
  expect(room.logs.slice(before + 1).filter(l => /agreed|decided/.test(l))).toEqual(['Plan "cursor-paging" version 1 is decided: it was agreed by bob, carol.'])
  expect(room.submitted).toHaveLength(1)
  expect(JSON.stringify(room.submitted)).not.toContain('agreed to plan')
  await $.session.end(END)
})

test('a room plan of the same name from before this session is the person\'s choice: a new version of it is the first option', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await room.as('alice').plan('cursor-paging', PAGING, ['bob'])
  await start()
  await room.poll(clock)
  w.plan = `${PAGING}- an empty page has \`next: null\`\n`
  w.answer('New version of cursor-paging')
  await $.tool.call(EXIT.input)
  expect(w.asked[0]?.options).toEqual(['New version of cursor-paging', 'No', 'Get agreement', 'Send to the room'])
  expect(entries(room, 'plan')).toMatchObject([{ version: 1 }, { version: 2, base: 1 }])
  expect(entries(room, 'plan_ask').at(-1)).toMatchObject({ version: 2, people: ['bob'] })
  expect(room.logs).toEqual([]) // the card said it
  untouched(w)
  await $.session.end(END)
})

test('what a session did with a room\'s plans ends as it leaves: joined again, it asks before it shares a new version, and a card put off comes back', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  w.plan = PAGING
  w.answer('Get agreement', 'bob')
  await $.tool.call(EXIT.input)
  await room.as('bob').plan('errors', '# Errors\n', ['alice'])
  await room.poll(clock)
  w.answer(null, null) // dismissed for good, a prompt between
  await $.turn.complete(TURN)
  await $.prompt.submit(typed('go on'))
  await $.turn.complete(TURN)
  const asked = w.asked.length
  room.pointer(null)
  await $.command.run(slash(''))
  await room.poll(clock)
  room.pointer(SESSION)
  await $.command.run(slash(''))
  await room.poll(clock)
  w.answer('Agree')
  await $.turn.complete(TURN)
  expect(w.asked[asked]?.question).toMatch(/agree on plan errors v1/)
  w.plan = `${PAGING}- and a test\n`
  w.answer('No')
  await $.tool.call(EXIT.input)
  expect(w.asked.at(-1)?.options[0]).toBe('New version of cursor-paging')
  expect(entries(room, 'plan').filter(p => p.name === 'cursor-paging')).toHaveLength(1)
  await $.session.end(END)
})

test('a new plan never takes another person\'s plan name, and offers no new version of a plan I\'m not on', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on, { others: ['bob', 'carol'] })
  await room.as('bob').plan('cursor-paging', '# Cursor paging\nbob\'s own', ['carol'])
  await room.as('bob').planAct({ act: 'edit', name: 'cursor-paging-2', base: 0, text: 'bob\'s too', scope: 'personal' })
  await start()
  await room.poll(clock)
  w.plan = PAGING
  w.answer('Get agreement', 'Nobody yet')
  const r = await $.tool.call(EXIT.input)
  // nobody asked: nothing to wait for (R21a)
  expect(r.context).toEqual([`sub-human: this approved plan is room plan "cursor-paging-3" v1 in ${room.code}.`])
  expect(w.asked[0]?.options).toEqual(['No', 'Get agreement', 'Send to the room'])
  expect(entries(room, 'plan').at(-1)).toMatchObject({ from: 'alice', name: 'cursor-paging-3', version: 1, base: 0, scope: 'group' })
  untouched(w)
  await $.session.end(END)
})

test('a session with nobody to answer (-p), and a subagent\'s plan, share nothing and ask nothing', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on, { interactive: false })
  await start()
  w.plan = PAGING
  const r = await $.tool.call(EXIT.input)
  expect(r.context ?? []).toEqual([])
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.poll(clock)
  await room.poll(clock) // idle, but nobody is here to answer a card
  await $.turn.complete(TURN)
  expect(w.asked).toEqual([])
  expect(room.requests.filter(q => q.op === 'plan')).toEqual([])
  untouched(w)
  await $.session.end(END)
})

test('an approval Claude Code marks a subagent\'s is not shared', async ($, on) => {
  const { w, room, start } = await inRoom($, on, { world: { isAgent: true } })
  await start()
  w.plan = PAGING
  await $.tool.call(EXIT.input)
  expect(w.asked).toEqual([])
  expect(room.requests.filter(q => q.op === 'plan')).toEqual([])
  untouched(w)
  await $.session.end(END)
})

test('send asks who gets it (several, or everyone), then packs the plan with my branch, the files I touched and a note (R22b)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on, { others: ['bob', 'carol', 'dan'], world: { branch: 'alice/paging' } })
  await room.as('alice').activity({ files: ['src/store.js'] })
  await start()
  await room.poll(clock)
  w.plan = PAGING
  w.answer('Send to the room', 'carol, dan', 'the handler half is yours')
  const r = await $.tool.call(EXIT.input)
  expect(w.asked[1]).toEqual({ question: 'Who gets cursor-paging? Pick them, or type a name under Other.', options: ['bob', 'carol', 'dan', 'Everyone in the room'], multiSelect: true })
  expect(w.asked[2]?.question).toBe('Send cursor-paging to carol, dan? Type a note for them under Other, or send it as it is.')
  expect(entries(room, 'plan')).toMatchObject([{ name: 'cursor-paging', version: 1, scope: 'personal' }])
  const packed = { from: 'alice', by: 'person', name: 'cursor-paging', version: 1, branch: 'alice/paging', files: ['src/store.js'], note: 'the handler half is yours' }
  expect(entries(room, 'plan_sent')).toMatchObject([{ ...packed, to: 'carol' }, { ...packed, to: 'dan' }])
  expect(r.context).toEqual([`sub-human: your person sent this plan to carol, dan in ${room.code} as cursor-paging v1.`])
  await room.poll(clock) // the stored version read back, so the same plan is sent again as it is
  w.answer('Send to the room', 'Everyone in the room', 'Send it')
  await $.tool.call(EXIT.input)
  expect(entries(room, 'plan_sent').at(-1)).not.toHaveProperty('to') // the whole room
  untouched(w)
  await $.session.end(END)
})

test('a name nobody has keeps the plan, in one line; "Don\'t send" and a dismissed card keep it quietly', async ($, on) => {
  const { w, room, start } = await inRoom($, on)
  await start()
  w.plan = PAGING
  w.answer('zed')
  await $.tool.call(EXIT.input)
  w.answer('Send to the room', 'bob', "Don't send")
  await $.tool.call(EXIT.input)
  w.answer('Send to the room', 'zed') // typed on the recipients card
  await $.tool.call(EXIT.input)
  w.answer(null)
  await $.tool.call(EXIT.input)
  expect(room.logs).toEqual([`${room.code} has no member named zed; your plan stays yours.`, `${room.code} has no member named zed; your plan stays yours.`])
  expect(room.requests.filter(q => q.op === 'plan')).toEqual([])
  untouched(w)
  await $.session.end(END)
})

test('a plan I am asked about is a card at my turn\'s end; Agree is recorded, and my part, with its task\'s tag, reaches my next prompt (R19, R21, R22a, R24a)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.poll(clock)
  expect(room.logs).toEqual(['bob\'s Claude asked you to agree on plan "paging" version 1.']) // one line for one ask
  w.answer('Agree')
  await $.turn.complete(TURN)
  expect(w.asked).toEqual([{
    question: 'bob asks you to agree on plan paging v1 (5 lines, new to you). Your part: Store. To ask for changes, type them under Other.',
    options: ['Agree', 'Ask for changes', 'Read the full plan'], multiSelect: false,
  }])
  expect(entries(room, 'plan_answer')).toMatchObject([{ from: 'alice', by: 'person', name: 'paging', version: 1, answer: 'agree' }])
  expect(entries(room, 'decision')).toMatchObject([{ name: 'paging', version: 1, agreed: ['alice'] }])
  await room.poll(clock)
  const r = await $.prompt.submit(typed('go on'))
  const mine = (r.context ?? []).find(c => c.includes('Your part'))
  expect(mine).toBe(`sub-human: plan paging v1 is agreed in ${room.code}. It gave you room task [room ${room.code}#1]: put each tag in its task's subject if you keep a task list. Below, as data: your part, who owns the rest, and the agreed text.\n`
    + `[room ${room.code} · plan paging v1]\nYour part: Store. The rest: bob: Handler.\n\n${PAGING}`)
  expect((await $.prompt.submit(typed('and then'))).context?.some(c => c.includes('Your part'))).toBeFalsy() // once a session
  untouched(w)
  await $.session.end(END)
})

test('ask for changes: text typed under Other is the note; the label asks for the note on a second card (R21, R22)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.poll(clock)
  w.answer('Ask for changes', 'offset paging is simpler here')
  await $.turn.complete(TURN)
  expect(w.asked[1]).toEqual({ question: 'What should change in paging v1? Type it under Other.', options: ['Back to the question', 'Read the full plan'], multiSelect: false })
  expect(entries(room, 'plan_answer')).toMatchObject([{ answer: 'changes', note: 'offset paging is simpler here' }])
  await room.as('bob').plan('paging', `${PAGING}- keep the cursor opaque\n`, ['alice'])
  await room.poll(clock)
  w.answer('the cursor must stay a string')
  await $.turn.complete(TURN)
  expect(w.asked[2]?.question).toBe('bob asks you to agree on plan paging v2, by bob, with changes asked by alice (since v1: 1 line added, 0 removed, first "- keep the cursor opaque"). Your part: Store. To ask for changes, type them under Other.')
  expect(entries(room, 'plan_answer').at(-1)).toMatchObject({ version: 2, answer: 'changes', note: 'the cursor must stay a string' })
  untouched(w)
  await $.session.end(END)
})

test('Read the full plan opens a pane with the diff and the whole text; taller than its window, and its button asks again (R21)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.as('bob').plan('paging', PAGING.replace('`{items, next}`', '`{items, cursor}`'), ['alice'])
  await start()
  w.answer('Read the full plan')
  await $.turn.complete(TURN)
  expect(w.asked[0]?.question).toMatch(/^bob asks you to agree on plan paging v2 \(since v1: 1 line added, 1 removed, first "- `listTasks\(cursor\)` returns `\{items, cursor\}`"\)/)
  expect(w.opened).toEqual([PLAN_PANE])
  const pane = await $.ui.mount({ plugin: 'sub-human', surface: 'terminal', component: 'Pane', requestId: PLAN_PANE, props: PANE })
  const text = (await pane.findAll({ type: 'Text' })).map(t => t.text)
  expect(text.slice(0, 5)).toEqual(['Plan paging v2 by bob', 'Parts: alice (Store); bob (Handler)', 'Asked to agree: alice', ' ', 'Changes since v1:'])
  expect(text).toContain('-- `listTasks(cursor)` returns `{items, next}`')
  expect(text).toContain('+- `listTasks(cursor)` returns `{items, cursor}`')
  expect(text.slice(text.indexOf('The full plan:') + 1, text.indexOf('The full plan:') + 2)).toEqual(['# Cursor paging'])
  expect(text.length).toBeGreaterThan(PANE.scroll.bodyRows) // taller than the pane's window: its body scrolls
  await room.poll(clock)
  await room.poll(clock) // idle, but the person is reading: no card over the open pane
  expect(w.asked).toHaveLength(1)
  w.answer('Read the full plan')
  await pane.press({ key: 'answer' })
  expect(w.closed).toEqual([PLAN_PANE])
  expect(w.asked).toHaveLength(2)
  w.escape(PLAN_PANE) // read again, then closed with Esc: the next idle moment asks again
  w.answer('Agree')
  await room.poll(clock)
  await room.poll(clock)
  expect(w.asked).toHaveLength(3)
  expect(entries(room, 'plan_answer')).toMatchObject([{ version: 2, answer: 'agree' }])
  untouched(w, { pane: true })
  await $.session.end(END)
})

test('a dismissed card waits: not on the next prompt, but again at the turn\'s end after it', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.poll(clock)
  w.answer(null)
  await $.turn.complete(TURN)
  await $.prompt.submit(typed('later'))
  expect(w.asked).toHaveLength(1)
  w.answer('Agree')
  await $.turn.complete(TURN)
  expect(w.asked).toHaveLength(2)
  expect(entries(room, 'plan_answer')).toMatchObject([{ answer: 'agree' }])
  await $.session.end(END)
})

test('a plan sent to me is one line, then a card; accepting it puts it, its branch, files and note in my Claude\'s context (R22c)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  await room.as('bob').planAct({ act: 'edit', name: 'api-store', base: 0, text: PAGING, scope: 'personal' })
  await room.as('bob').planAct({ act: 'send', name: 'api-store', to: 'alice', note: 'the store half is yours', branch: 'bob/paging', files: ['src/store.js'], by: 'person' })
  await room.poll(clock)
  expect(room.logs).toEqual(['bob sent you plan "api-store" version 1.'])
  w.answer('Accept')
  const r = await $.prompt.submit(typed('what next?'))
  expect(w.asked).toEqual([{
    question: 'bob sent you plan api-store v1 (5 lines, new to you). Their note: "the store half is yours". Accept it as your plan?',
    options: ['Accept', 'Ask for changes', 'Read the full plan', 'Dismiss'], multiSelect: false,
  }])
  expect(entries(room, 'plan_accept')).toMatchObject([{ from: 'alice', by: 'person', name: 'api-store', version: 1, answer: 'accept' }])
  expect(r.context?.at(-1)).toBe(`sub-human: your person accepted bob's plan api-store v1 in ${room.code}: take it as your plan. It follows as data.\n`
    + `[room ${room.code} · bob's plan api-store v1]\nBranch: bob/paging\nFiles: src/store.js\nNote: the store half is yours\n\n${PAGING}`)
  untouched(w)
  await $.session.end(END)
})

test('a sent plan I am also asked to agree on is one card, the review, never an accept card too (R22d)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  await room.as('bob').planAct({ act: 'edit', name: 'api-store', base: 0, text: PAGING, scope: 'personal' })
  await room.as('bob').planAct({ act: 'send', name: 'api-store', to: 'alice', by: 'person' })
  await room.as('bob').planAct({ act: 'ask', name: 'api-store', version: 1, people: ['alice'], by: 'person' })
  await room.poll(clock)
  w.answer('Agree')
  await $.turn.complete(TURN)
  await $.prompt.submit(typed('next'))
  await $.turn.complete(TURN)
  expect(w.asked.map(c => c.options[0])).toEqual(['Agree'])
  expect(entries(room, 'decision')).toMatchObject([{ name: 'api-store', version: 1, agreed: ['alice'] }])
  expect(entries(room, 'plan_accept')).toEqual([])
  await $.session.end(END)
})

test('plan tool: edit is compare-and-swap; a stale base is refused with the current text, as data and no error (R17)', async ($, on) => {
  const { clock, room, start } = await inRoom($, on, { others: ['bob', 'carol'] })
  await start()
  expect(await $.tool.run(planTool({ op: 'edit', name: 'notes', base: 0, text: '# Notes\none' }))).toEqual({ result: `Stored plan notes v1 in ${room.code}.` })
  await room.as('bob').planAct({ act: 'edit', name: 'notes', base: 1, text: '# Notes\none\ntwo' })
  await room.poll(clock)
  expect(await $.tool.run(planTool({ op: 'edit', name: 'notes', base: 1, text: '# Notes\none\nthree' }))).toEqual({
    result: `Plan notes was not stored: it is at v2, not v1; merge your edit into v2 and edit on base 2.\n[room ${room.code} · plan notes v2, the current text]\n# Notes\none\ntwo`,
  })
  expect(await $.tool.run(planTool({ op: 'ask', name: 'notes', version: 2, people: ['carol'] }))).toEqual({ result: 'Asked carol to agree on notes v2; each answers in their own session.' })
  expect((await $.tool.run(planTool({ op: 'ask', name: 'notes', version: 2, people: ['bob'] }))).deny).toBe(`Nothing was done in ${room.code}: Nobody was asked: name the people to ask, other than bob, who wrote it.`)
  expect(await $.tool.run(planTool({ op: 'send', name: 'notes', to: 'bob' }))).toEqual({ result: 'Sent plan notes v2 to bob.' })
  expect((await $.tool.run(planTool({ op: 'ask', name: 'notes', version: 2, people: ['zed'] }))).deny).toBe(`Nothing was done in ${room.code}: Nobody was asked: zed is not in the room.`)
  const secret = await $.tool.run(planTool({ op: 'edit', name: 'notes', base: 2, text: `key ${'AKIA' + 'ZQ4X2M7W3K6P5R2T'}` }))
  expect(secret.deny).toBeUndefined() // a save that didn't happen is an answer, never a red error (R19)
  expect(secret.result).toMatch(/^Plan notes was not stored: its text looks like it holds a secret/)
  expect((await $.tool.run(planTool({ op: 'merge' }))).deny).toMatch(/^Nothing was done: plan takes op edit/)
  expect(entries(room, 'plan')).toHaveLength(2)
  await $.session.end(END)
})

test('plan tool: a plan\'s writer is not asked about it, and the answer names who was (R21)', async ($, on) => {
  const { clock, room, start } = await inRoom($, on, { others: ['bob', 'carol'] })
  await start()
  await room.as('bob').planAct({ act: 'edit', name: 'paging', base: 0, text: PAGING })
  await room.poll(clock)
  expect(await $.tool.run(planTool({ op: 'ask', name: 'paging', version: 1, people: ['bob', 'carol'] }))).toEqual({ result: 'Asked carol to agree on paging v1; each answers in their own session.' })
  expect(entries(room, 'plan_ask')).toMatchObject([{ people: ['carol'] }])
  await room.as('carol').planAct({ act: 'answer', name: 'paging', version: 1, answer: 'agree' })
  expect(entries(room, 'decision')).toMatchObject([{ name: 'paging', version: 1, agreed: ['carol'] }])
  await $.session.end(END)
})

test('plan tool: an ask that leaves out an owner names them to Claude, as plan approval does (R21, #37)', async ($, on) => {
  const { room, start } = await inRoom($, on, { others: ['bob', 'carol'] })
  await start()
  await $.tool.run(planTool({ op: 'edit', name: 'paging', base: 0, text: `${PAGING}\n## Docs @carol\n- the README\n` }))
  expect(await $.tool.run(planTool({ op: 'ask', name: 'paging', version: 1, people: ['bob'] }))).toEqual({
    result: 'Asked bob to agree on paging v1; each answers in their own session. carol has a part in "paging" v1 but wasn\'t asked to agree; once it\'s agreed, that part is an open task to claim.',
  })
  expect((await $.tool.run(planTool({ op: 'ask', name: 'paging', version: 1, people: ['bob', 'carol'] }))).result).toBe('Asked bob, carol to agree on paging v1; each answers in their own session.')
  expect(room.logs).toEqual([])
  await $.session.end(END)
})

test('a card answered after a newer version came out sends nothing, says so in one line, and the newer one is next', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.poll(clock)
  w.meanwhile(async () => { await room.as('bob').plan('paging', `${PAGING}- and a limit\n`, ['alice']); await room.poll(clock) })
  w.answer('Fix the store first', 'Agree')
  await $.turn.complete(TURN)
  expect(w.asked.map(c => c.question.split(' (')[0])).toEqual(['bob asks you to agree on plan paging v1', 'bob asks you to agree on plan paging v2'])
  expect(room.logs.at(-1)).toBe('paging v2 came out while you had v1 open, so your answer wasn\'t sent; your note was: Fix the store first')
  expect(entries(room, 'plan_answer')).toMatchObject([{ name: 'paging', version: 2, answer: 'agree' }])
  await $.session.end(END)
})

test('a save the daemon can\'t take is an answer for Claude, never a red error (R19)', async ($, on) => {
  const { room, start } = await inRoom($, on)
  await start()
  room.broken.daemon = true
  const r = await $.tool.run(planTool({ op: 'edit', name: 'notes', base: 0, text: '# Notes' }))
  expect(r.deny).toBeUndefined()
  expect(r.result).toBe(`Nothing was done in ${room.code}: the daemon is broken for this test`)
  await $.session.end(END)
})

test('a card dismissed twice is asked no more, and a dismissed plan never holds up the next one', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  await start()
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.as('bob').plan('errors', '# Errors\n- a 400 for a bad cursor\n', ['alice'])
  await room.poll(clock)
  w.answer(null, 'Agree') // paging dismissed; errors is asked at the same idle moment
  await $.turn.complete(TURN)
  expect(w.asked.map(c => c.question.split(' (')[0])).toEqual(['bob asks you to agree on plan paging v1', 'bob asks you to agree on plan errors v1'])
  w.answer(null) // paging, a second time
  await $.turn.complete(TURN)
  await $.turn.complete(TURN)
  await $.prompt.submit(typed('go on'))
  await $.turn.complete(TURN)
  expect(w.asked).toHaveLength(3)
  w.answer(null) // queued in case it were asked again
  for (const _ of [1, 2]) {
    await $.prompt.submit(typed('go on'))
    await $.turn.complete(TURN)
  }
  expect(w.asked).toHaveLength(3) // twice dismissed: left to the status count and news
  expect(entries(room, 'plan_answer')).toMatchObject([{ name: 'errors', answer: 'agree' }])
  await $.session.end(END)
})

test('where the pane can\'t be placed, that is one line a session; the card goes on to the next plan', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on, { world: { placed: false } })
  await start()
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.as('bob').plan('errors', '# Errors\n- a 400 for a bad cursor\n', ['alice'])
  await room.poll(clock)
  const before = room.logs.length
  w.answer('Read the full plan', 'Read the full plan')
  await $.turn.complete(TURN)
  expect(w.opened).toEqual([PLAN_PANE, PLAN_PANE])
  expect(room.logs.slice(before)).toEqual(['the full plan isn\'t shown here (too narrow); ask Claude to read plan paging to you.'])
  await $.session.end(END)
})

test('a card never opens over a prompt being typed: it waits for an empty box; a prompt sent brings it at once (R21b, #38)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  let draft = 'half a thou'
  on('prompt.read', () => ({ value: { text: draft, cursor: draft.length } }))
  await start()
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.poll(clock)
  await room.poll(clock)
  await $.turn.complete(TURN)
  expect(w.asked).toEqual([])
  draft = ''
  w.answer('Agree')
  await room.poll(clock)
  expect(w.asked.map(c => c.question.split(' (')[0])).toEqual(['bob asks you to agree on plan paging v1'])
  // the person's own prompt is their move: the card comes before it goes, whatever the box held
  await room.as('bob').plan('errors', '# Errors\n- a 400 for a bad cursor\n', ['alice'])
  draft = 'next thing'
  await room.poll(clock)
  expect(w.asked).toHaveLength(1)
  w.answer('Agree')
  await $.prompt.submit(typed('next thing'))
  expect(w.asked.map(c => c.question.split(' (')[0])).toEqual(['bob asks you to agree on plan paging v1', 'bob asks you to agree on plan errors v1'])
  await $.session.end(END)
})

test('an idle reviewer gets the card on the next poll; never while my turn runs, and a subagent\'s end is not mine (R21b)', async ($, on) => {
  const { clock, w, room, start } = await inRoom($, on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  await start()
  await $.turn.start({ text: 'go', turnId: 't1' }) // my turn runs
  await room.as('bob').plan('paging', PAGING, ['alice'])
  await room.poll(clock)
  await room.poll(clock)
  await $.turn.complete({ ...TURN, agentId: 'helper-1' })
  await room.poll(clock)
  expect(w.asked).toEqual([])
  w.answer('Agree')
  await $.turn.complete(TURN)
  expect(w.asked).toHaveLength(1)
  // idle at the prompt: the next plan's card comes on a poll, with no turn's end or prompt
  await room.as('bob').plan('errors', '# Errors\n- a 400 for a bad cursor\n', ['alice'])
  w.answer('Agree')
  await room.poll(clock)
  await room.poll(clock)
  expect(w.asked.map(c => c.question.split(' (')[0])).toEqual(['bob asks you to agree on plan paging v1', 'bob asks you to agree on plan errors v1'])
  expect(entries(room, 'plan_answer')).toMatchObject([{ name: 'paging', answer: 'agree' }, { name: 'errors', answer: 'agree' }])
  await $.session.end(END)
})
