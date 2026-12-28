// band.ts: the row above the prompt while I am the only one here in a room hosted here (R30): its one press makes
// an invite through the same daemon op as `/room invite` and copies it; the line is never logged or put in context,
// cancel takes it back, and it goes when anyone else is here, on a leave, in -p, under a survey, while the host is
// away, in a room hosted elsewhere, and when SUB_HUMAN_CC_OFF names it.
import type { On, UiCopyResult } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'
import { expect, mock, test } from 'claude-code/testing'
import type { LinkStatus } from '../core/api.js'
import type { Room } from '../test/support/seed-room.js'
import { END, START, expandReply, seedRoom, slash } from '../test/support/seed-room.js'
import { typed } from '../test/support/plan-cards.js'
import { inviteText } from '../core/join.js'

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 140, scroll: { offset: 0, bodyRows: 9 }, view: {} } as const
const WORD = '0123456789abcdefghjkmnpqrstvwxyz0123456789abcdefghjkmnpqrstvwxyz0123456789abcd'
const LINE = `https://devbox.tail1234.ts.net/otter-4821#${WORD}`
const ALONE = 'Room otter-4821.'
const CREATED = 'Room otter-4821 created.'
const COPIED = 'Invite copied.'
const MIN = 60_000

interface Alone {
  readonly interactive?: boolean;
  readonly link?: LinkStatus; readonly env?: Readonly<Record<string, string>>; readonly survey?: boolean;
  /** bob in the room, in this state. */
  readonly here?: 'idle' | 'away';
  /** Nothing can be copied here, and why. */
  readonly noCopy?: 'no-clipboard';
}
/** Me in otter-4821, the band mounted. */
async function alone($: Engine, on: On, o: Alone = {}) {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: o.here ? ['bob'] : [], now: clock.now, ...(o.env && { env: o.env }) })
  if (o.here) await room.as('bob').presence(o.here)
  if (o.link) room.link = o.link
  let asked = 0
  const copied: { text: string; surface?: string }[] = []
  on('tool.call', (_, e, next) => { if (e.tool === 'AskUserQuestion') asked++; return next(e) })
  let invalidated = 0
  on('ui.invalidate', (_, e, next) => { invalidated++; return next(e) }) // counted; the kit still redraws
  on('ui.copy', (_, e) => {
    copied.push({ text: e.text, ...(e.surface && { surface: e.surface }) })
    const value: UiCopyResult = o.noCopy === undefined ? { isCopied: true } : { isCopied: false, reason: o.noCopy }
    return { value }
  })
  await $.session.start({ ...START, isInteractive: o.interactive ?? true })
  await room.settled(clock)
  await clock.advance(1000)
  const band = await $.ui.mount({ plugin: 'sub-human', surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: { ...BAND, hasSurvey: o.survey ?? false } })
  // the row's text, each part's style aside (the colours are their own test)
  const shown = async () => ({
    text: (await band.findAll({ type: 'Text' })).slice(0, 1).map(t => t.text),
    buttons: (await band.findAll({ type: 'Button' })).map(b => b.key),
  })
  return { clock, room, band, copied, shown, asked: () => asked, redraws: () => invalidated }
}
async function polls(room: Room, clock: MockClock, n = 2): Promise<void> { for (let i = 0; i < n; i++) await room.poll(clock) }
const ready = (room: Room, clock: MockClock) => { room.invite = { line: LINE, id: 'inv1', expires: clock.now() + 2 * MIN } }

test('alone in my room: one row with one way to invite; gone once someone else is here, back when they go, gone on my leave', async ($, on) => {
  const { clock, room, shown, redraws } = await alone($, on)
  expect(await shown()).toEqual({ text: [ALONE], buttons: ['invite'] })
  room.answer = expandReply('You opened room otter-4821 as alice. Others on this machine type /room to join.')
  await $.command.run(slash(''))
  await polls(room, clock)
  expect((await shown()).text).toEqual([CREATED]) // only right after this session made it
  const before = redraws()
  await room.as('bob').joined() // nothing else happens: the join alone redraws the mounted row away
  await room.poll(clock)
  expect(redraws()).toBeGreaterThan(before)
  expect(await shown()).toEqual({ text: [], buttons: [] })
  await room.as('bob').left()
  await polls(room, clock)
  expect((await shown()).text).toEqual([CREATED])
  room.pointer(null)
  await $.command.run(slash('leave'))
  await polls(room, clock)
  expect(await shown()).toEqual({ text: [], buttons: [] })
  await $.session.end(END)
})

const HIDDEN: readonly (readonly [string, Alone])[] = [
  ['a survey holds the band', { survey: true }],
  ['bob is here, idle, as the hint names him', { here: 'idle' }],
  ['bob is away but still in the room', { here: 'away' }],
  ['the host is away', { link: { phase: 'host_away', why: 'the host is away' } }],
  ['the room is hosted elsewhere', { link: { phase: 'online', why: null } }],
  ['SUB_HUMAN_CC_OFF names it', { env: { SUB_HUMAN_CC_OFF: 'invite-band' } }],
  ['the session is -p', { interactive: false }],
]
for (const [why, o] of HIDDEN) {
  test(`alone, but ${why}: no row`, async ($, on) => {
    const { shown } = await alone($, on, o)
    expect(await shown()).toEqual({ text: [], buttons: [] })
    await $.session.end(END)
  })
}

test('the row\'s text is dim; each button is one run in Claude\'s colour, brackets and all, so its highlight is one block', async ($, on) => {
  const { clock, room, band } = await alone($, on)
  const styled = async () => [
    ...(await band.findAll({ type: 'Text' })).map(t => [t.text, t.props.dimColor ?? t.props.color]),
    ...(await band.findAll({ type: 'Button' })).map(b => [b.key, b.props.plain]),
  ]
  expect(await styled()).toEqual([[ALONE, true], ['[ Invite someone ]', 'claude'], ['invite', true]])
  ready(room, clock)
  await band.press({ key: 'invite' })
  expect(await styled()).toEqual([[COPIED, true], ['[ copy again ]', 'claude'], ['[ cancel ]', 'claude'], ['copy', true], ['cancel', true]])
  await $.session.end(END)
})

test('one press makes an invite for nobody in particular and copies it, asking nothing; a refusal is one line; the row offers another once it expires (R30)', async ($, on) => {
  const { clock, room, band, asked, copied, shown } = await alone($, on)
  await clock.advance(5000)
  expect(room.requests.filter(r => r.op === 'invite')).toEqual([]) // none is made before the press: it may turn Funnel on
  await band.press({ key: 'invite' })
  expect(room.logs.at(-1)).toBe('No invite was made: Tailscale isn\'t running here')
  expect([(await shown()).text, copied]).toEqual([[ALONE], []])
  ready(room, clock)
  await band.press({ key: 'invite' })
  const invite = { op: 'invite', code: room.code, from: 'alice', name: '*', via: 'iroh' }
  expect(room.requests.filter(r => r.op === 'invite')).toEqual([invite, invite])
  expect(asked()).toBe(0)
  // how to install, then the line, on the clipboard of the surface pressed
  expect(copied).toEqual([{ text: inviteText(LINE), surface: 'terminal' }])
  expect(await shown()).toEqual({ text: [COPIED], buttons: ['copy', 'cancel'] })
  await band.press({ key: 'copy' })
  expect(copied.length).toBe(2)
  await clock.advance(2 * MIN)
  await polls(room, clock)
  expect(await shown()).toEqual({ text: [ALONE], buttons: ['invite'] })
  await $.session.end(END)
})

test('the invite goes the way SUB_HUMAN_INVITE says; one that says nothing it can be is iroh', async ($, on) => {
  const { clock, room, band } = await alone($, on, { env: { SUB_HUMAN_INVITE: 'tailnet' } })
  ready(room, clock)
  await band.press({ key: 'invite' })
  expect(room.requests.filter(r => r.op === 'invite').map(r => r.op === 'invite' && r.via)).toEqual(['tailnet'])
  await $.session.end(END)
})

test('with no Invite through setting chosen, the band invites through iroh, the manifest\'s default (R29d)', async ($, on) => {
  const { clock, room, band } = await alone($, on)
  ready(room, clock)
  await band.press({ key: 'invite' })
  expect(room.requests.filter(r => r.op === 'invite').map(r => r.op === 'invite' && r.via)).toEqual(['iroh'])
  await $.session.end(END)
})

test('a setting of ssh invites over ssh (R29d)', { options: { invite: 'ssh' } }, async ($, on) => {
  const { clock, room, band } = await alone($, on)
  ready(room, clock)
  await band.press({ key: 'invite' })
  expect(room.requests.filter(r => r.op === 'invite').map(r => r.op === 'invite' && r.via)).toEqual(['ssh'])
  await $.session.end(END)
})

test('SUB_HUMAN_INVITE comes before the Invite through setting (R29d)', { options: { invite: 'ssh' } }, async ($, on) => {
  const { clock, room, band } = await alone($, on, { env: { SUB_HUMAN_INVITE: 'tailnet' } })
  ready(room, clock)
  await band.press({ key: 'invite' })
  expect(room.requests.filter(r => r.op === 'invite').map(r => r.op === 'invite' && r.via)).toEqual(['tailnet'])
  await $.session.end(END)
})

test('where nothing can be copied, one line says why and the row shows the line to select', async ($, on) => {
  const { clock, room, band, shown } = await alone($, on, { noCopy: 'no-clipboard' })
  ready(room, clock)
  await band.press({ key: 'invite' })
  expect(room.logs.at(-1)).toBe('nothing was copied (no-clipboard); select the line above the prompt instead.')
  expect(await shown()).toEqual({ text: [`Send this: /room join ${LINE}`], buttons: ['copy', 'cancel'] })
  await $.session.end(END)
})

test('no log line or context carries the line\'s secret', async ($, on) => {
  const { clock, room, band } = await alone($, on)
  ready(room, clock)
  await band.press({ key: 'invite' })
  const sent = await $.prompt.submit(typed('who is here?'))
  await polls(room, clock)
  expect(JSON.stringify([room.logs, room.debug, sent, room.submitted])).not.toContain(WORD)
  await $.session.end(END)
})

test('cancel takes the invite back at the daemon and the row offers another', async ($, on) => {
  const { clock, room, band, shown } = await alone($, on)
  ready(room, clock)
  await band.press({ key: 'invite' })
  await band.press({ key: 'cancel' })
  expect(room.requests.filter(r => r.op === 'uninvite')).toEqual([{ op: 'uninvite', code: room.code, from: 'alice', id: 'inv1' }])
  expect((await shown()).text).toEqual([ALONE])
  await $.session.end(END)
})
