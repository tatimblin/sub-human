// The scenes "join" and "remote join", the host's side (R30): the Let in / Refuse card, shown once per joiner, naming
// them, their machine, a name mismatch and the check string, and its answer posted to the daemon.
import type { On } from 'claude-code'
import { test, expect, mock } from 'claude-code/testing'
import * as v from '../vendor/valibot.mjs'
import { END, START as IN_ROOM, expandReply, seedRoom, slash } from '../test/support/seed-room.js'

const START = { cwd: '/work/api', surface: 'terminal', isInteractive: true } as const
const INVITE = slash('invite bob')
/** What the invite verb answers, through the command hook beneath (command.ts). */
const INVITED = 'Send bob this. It works once, and you\'ll be asked to let them in.'
const ASK = { id: 'a1', code: 'otter-4821', kind: 'admit', name: 'bob', expected: 'bob', machine: 'bob-laptop', check: '1f2e-3d4c', member: false }

/** The daemon beneath: answers asks once with `asks`, records every request, and answers the card with `pick`. */
function world(on: On, asks: readonly object[], pick: string | null, text?: string) {
  mock.env(on, { HOME: '/u', SUB_HUMAN_HOME: '/u/sh' })
  const clock = mock.clock(on)
  const sent: { op: string; [k: string]: unknown }[] = []
  const asked: string[] = []
  const logged: string[] = []
  let left = [...asks]
  on('http.fetch', (_, e) => {
    const body = v.parse(v.looseObject({ op: v.string() }), JSON.parse(String(e.init?.body ?? '{}')))
    sent.push({ ...body, socketPath: e.init?.socketPath })
    const value = body.op === 'asks' ? { asks: left } : null
    if (body.op === 'asks') left = []
    return { value: { status: 200, ok: true, headers: {}, text: text ?? JSON.stringify({ ok: true, value }) } }
  })
  on('tool.call', (_, e) => {
    if (e.tool !== 'AskUserQuestion') return { isError: true, result: null, text: 'no' }
    const q = /"question":"((?:[^"\\]|\\.)*)"/.exec(JSON.stringify(e))?.[1]?.replace(/\\(.)/g, '$1') ?? ''
    asked.push(q)
    if (pick === null) throw new Error('dismissed')
    return { result: { answers: { [q]: pick } }, text: `answered ${pick}` }
  })
  on('ui.log', (_, e) => { if (e.to !== 'debug') logged.push(e.text); return { value: undefined } })
  const me = { id: 'sess-1' }
  on('session.id', () => ({ value: me.id }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.cwd', () => ({ value: START.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: expandReply(INVITED), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  return { clock, sent, asked, logged, me }
}

test('a joiner waiting: the card names them, their machine and the check; Let in is posted for this session (R30)', async ($, on) => {
  const w = world(on, [ASK], 'Let in')
  await $.session.start(START)
  await $.command.run(INVITE)
  await w.clock.advance(3000)
  await w.clock.advance(3000)
  expect(w.asked).toEqual(['Let bob on bob-laptop into otter-4821? Check 1f2e-3d4c matches theirs.'])
  expect(w.sent.filter(s => s.op === 'admit')).toEqual([{ op: 'admit', session: 'sess-1', code: 'otter-4821', id: 'a1', answer: 'let_in', socketPath: '/u/sh/daemon.sock' }])
})

test('after a /clear, whose new session id comes with no session.start, a joiner is still asked about (R30)', async ($, on) => {
  const w = world(on, [], 'Let in')
  await $.session.start(START)
  await $.command.run(INVITE)
  await w.clock.advance(3000)
  w.me.id = 'sess-2'
  await w.clock.advance(3000)
  expect(w.sent.filter(s => s.op === 'asks').map(s => s.session)).toEqual(['sess-1', 'sess-2'])
})

test('a name that is not the invite\'s, already a member, or in the room from another machine is on the card; a dismissed card is a Refuse (R30)', async ($, on) => {
  const w = world(on, [{ ...ASK, name: 'mallory' }, { ...ASK, id: 'a2', member: true }, { ...ASK, id: 'a3', member: true, as: 'bob2', holder: 'devbox' }, { ...ASK, id: 'a4', older: true }], null)
  await $.session.start(START)
  await $.command.run(INVITE)
  await w.clock.advance(3000)
  await w.clock.advance(3000)
  expect(w.asked[0]).toContain('mallory (the invite was for bob)')
  expect(w.asked[1]).toContain('bob is already a member there.')
  expect(w.asked[2]).toBe('Let bob on bob-laptop into otter-4821? bob joins as bob2 (bob is already in the room from devbox). Check 1f2e-3d4c matches theirs.')
  expect(w.asked[3]).toBe('Let bob on bob-laptop into otter-4821? Their sub-human is older than yours: if they can\'t connect, ask them to update it. Check 1f2e-3d4c matches theirs.')
  expect(w.sent.filter(s => s.op === 'admit').map(s => [s.id, s.answer])).toEqual([['a1', 'refuse'], ['a2', 'refuse'], ['a3', 'refuse'], ['a4', 'refuse']])
})

test('an invite for nobody in particular: the card names who asks and compares no name; used twice, it is one line (R30)', async ($, on) => {
  const w = world(on, [{ ...ASK, expected: '*' }, { ...ASK, id: 'a2', kind: 'again', expected: '*' }], 'Let in')
  await $.session.start(START)
  await $.command.run(INVITE)
  await w.clock.advance(3000)
  await w.clock.advance(3000)
  expect(w.asked).toEqual(['Let bob on bob-laptop into otter-4821? Check 1f2e-3d4c matches theirs.'])
  expect(w.logged.at(-1)).toBe('someone else also used an invite of yours; nobody got in with it')
})

test('a line dialled twice is one line; one that let someone in offers their removal', async ($, on) => {
  const w = world(on, [{ ...ASK, kind: 'again' }, { ...ASK, id: 'a2', kind: 'leaked' }], 'Remove bob')
  await $.session.start(START)
  await $.command.run(INVITE)
  await w.clock.advance(3000)
  expect(w.logged).toEqual([INVITED, 'someone else also used the invite for bob; nobody got in with it'])
  expect(w.sent.filter(s => s.op === 'admit').map(s => [s.id, s.answer])).toEqual([['a2', 'kick']])
})

test('an answer the module can\'t read is one line, not repeated on the next polls', async ($, on) => {
  const w = world(on, [], null, '{"ok":true,"value":{"asks":"nope"}}')
  await $.session.start(START)
  await $.command.run(INVITE)
  await w.clock.advance(3000)
  await w.clock.advance(3000)
  expect(w.logged.length).toBe(2)
  expect(w.logged[1]).toMatch(/^no joiner can be let in: /)
})

test('a session in no room that has not invited asks nothing', async ($, on) => {
  const w = world(on, [], null)
  await $.session.start(START)
  await w.clock.advance(9000)
  expect(w.sent.filter(s => s.op === 'asks')).toEqual([])
})

test('a host session in its room asks who waits without typing /room invite', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: [], now: clock.now })
  await $.session.start(IN_ROOM)
  await room.settled(clock)
  await clock.advance(3000)
  expect(room.requests.filter(r => r.op === 'asks').length).toBeGreaterThan(0)
  await $.session.end(END)
})
