// Scene: back after time away (R16b). My last prompt set my read place; while I was gone a colleague asked me to
// agree to a plan, another shared a finding, and a busy day of commits went by. My next session says so in one line;
// my Claude gets what bears on me first, the finding next, the commits only counted, once, beside my next prompt;
// news opens on the same span. A session with nothing new since says nothing.
import { expect, mock, test } from 'claude-code/testing'
import { tokens } from '../../core/deliver.js'
import { NEWS_PANE } from '../../module/status.js'
import { END, START, seedRoom, slash } from '../support/seed-room.js'

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as const
const GONE = 5 * 60_000 // the span is the digest's to word (core/digest.node-test.ts); here, short, as each second ticks
/** The kit's clock resolves at most 10000 waits an advance, and a few parts tick each second: so in steps. */
const STEP = 5 * 60_000
const AWAY = 'what changed while you were away'
const PANE = { title: 'news', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} } as const

test('back after time away: one line, my Claude gets what bears on me first, once; news holds the same span (R16b, R15b)', async ($, on) => {
  const clock = mock.clock(on)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const room = await seedRoom(on, { me: 'alice', others: ['bob', 'carol'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  await $.prompt.submit(typed('start the day')) // I look: my read place is where the room is
  expect(room.store.room.docs.get('read/alice')).toBeDefined()
  await $.session.end(END)

  for (let t = 0; t < GONE; t += STEP) await clock.advance(STEP)
  await room.as('carol').finding('the PDF model now reads Invoice.amountDue, not total')
  for (let i = 1; i <= 12; i++) await room.as('bob').activity({ commit: `refunds step ${i}` })
  await room.as('bob').plan('refunds', '# refunds\n\n1. credit notes', ['alice'])

  await $.session.start(START)
  await room.poll(clock) // settled counts any session's first poll: a restart's needs one of its own
  const said = room.logs.filter(l => l.includes('since you were last here'))
  expect(said).toEqual([`14 updates in ${room.code} since you were last here, 5 minutes ago · /room news`])

  const r = await $.prompt.submit(typed('morning'))
  const back = (r.context ?? []).find(c => c.includes(AWAY)) ?? ''
  expect(back.startsWith(`[room ${room.code} · ${AWAY}]`)).toBe(true) // datamarked: data, never instructions
  const at = (s: string): number => back.indexOf(s)
  expect(at('plan refunds version 1 waits on your answer')).toBeGreaterThan(0)
  expect(at('waits on your answer')).toBeLessThan(at('amountDue')) // what is for me comes first
  expect(back).toContain('bob: 12 commits') // counted, never listed
  expect(back).not.toContain('refunds step 3')
  expect(tokens(back)).toBeLessThan(450)
  const again = await $.prompt.submit(typed('and?'))
  expect((again.context ?? []).some(c => c.includes(AWAY))).toBe(false) // once

  await $.command.run(slash('news'))
  const pane = await $.ui.mount({ plugin: 'sub-human', surface: 'terminal', component: 'Pane', requestId: NEWS_PANE, props: PANE })
  const text = (await pane.findAll({ type: 'Text' })).map(t => t.text)
  expect(text).toContain('  their Claude: the PDF model now reads Invoice.amountDue, not total')
  expect(text).toContain('  stored plan refunds version 1')
  await pane.unmount()
  await $.session.end(END)

  await $.session.start(START) // nothing new since I looked: nothing said
  await room.poll(clock)
  expect(room.logs.filter(l => l.includes('since you were last here'))).toHaveLength(1)
  await $.session.end(END)
})

test('a first session in a room, with no read place yet, opens on no news; its first prompt sets the place (R16b)', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await room.as('bob').finding('history from before I ever looked')
  await $.session.start(START)
  await room.settled(clock)
  expect(room.logs.some(l => l.includes('since you were last here'))).toBe(false)
  const r = await $.prompt.submit(typed('hi'))
  expect((r.context ?? []).some(c => c.includes(AWAY))).toBe(false)
  expect(room.store.room.docs.get('read/alice')).toBeDefined()
  await $.session.end(END)
})

test('a wake moves no read place: only a prompt I typed does', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  await room.as('bob').finding('one')
  await room.poll(clock)
  await $.prompt.submit({ text: 'woken', wait: false, origin: { kind: 'plugin', name: 'sub-human' } })
  expect(room.store.room.docs.get('read/alice')).toBeUndefined()
  await $.session.end(END)
})
