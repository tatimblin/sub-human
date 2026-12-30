// The module's follow, capture and context hooks, case by case, on a seeded room (test/support/seed-room.ts).
import { expect, mock, test } from 'claude-code/testing'
import { docFile, fileKey, roomDir } from '../home.js'
import { EDIT, EDITED, END, HOME, SESSION, START, expandReply, seedRoom, slash } from '../test/support/seed-room.js'
import { PING_MS } from '../core/api.js'
import { DOC_KINDS } from '../core/entries.js'
import { POLL_MS } from './follow.js'

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as const

test('a slash command takes no context; the next prompt does', async ($, on) => {
  const clock = mock.clock(on)
  on('tool.call', { tool: 'Edit' }, () => EDIT.result)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  await $.tool.call(EDIT.input)
  await room.as('bob').finding(`${EDITED} changed`)
  await room.poll(clock)

  const cmd = await $.prompt.submit({ ...typed('/compact'), command: { name: 'compact', args: '' } })
  expect(cmd.context).toBeUndefined()
  expect((await $.prompt.submit(typed('go'))).context?.join('\n')).toContain(`${EDITED} changed`)
  await $.session.end(END)
})

test('a line the daemon has for the person, a kept write that did not land, is said once at a ping (R32)', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  const line = `your claim on task #3 in ${room.code} wasn't kept: task #3 is bob's`
  room.told.push(line)
  await clock.advance(PING_MS)
  await room.poll(clock)
  await clock.advance(PING_MS)
  await room.poll(clock)
  expect(room.logs.filter(l => l === line)).toHaveLength(1)
  await $.session.end(END)
})

test('a document whose file did not change is not read again', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob', 'carol'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  await room.as('bob').activity({ files: ['a.js'] })
  await room.poll(clock)
  const bobs = docFile(roomDir(HOME, await fileKey(room.code)), 'activity', 'bob')
  expect(room.reads.get(bobs)).toBe(1)
  await room.as('carol').presence('idle') // a new documents stamp
  await room.poll(clock)
  expect(room.reads.get(bobs)).toBe(1)
  await $.session.end(END)
})

test('new lines alone list no documents: only a new documents stamp does', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  const lists = (): number => [...room.reads].filter(([k]) => k.startsWith('list:')).reduce((a, [, n]) => a + n, 0)
  await room.as('bob').finding('one') // the tail loses the stamp the seeding left: one listing
  await room.poll(clock)
  const before = lists()
  await room.as('bob').finding('two')
  await room.poll(clock)
  expect(lists()).toBe(before)
  await room.as('bob').presence('idle')
  await room.poll(clock)
  expect(lists()).toBe(before + DOC_KINDS.length) // one listing per document kind
  await $.session.end(END)
})

test('an idle poll is one read of the tail file', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  const before = [...room.reads.values()].reduce((a, b) => a + b, 0)
  await room.poll(clock)
  expect([...room.reads.values()].reduce((a, b) => a + b, 0)).toBe(before + 1)
  await $.session.end(END)
})

test('my activity document grows from what the room holds, and the daemon refusing is one line a session', async ($, on) => {
  const clock = mock.clock(on)
  on('tool.call', { tool: 'Edit' }, () => EDIT.result)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await room.as('alice').activity({ files: ['old.js'] }) // from an earlier session
  await $.session.start(START)
  await room.settled(clock)
  await $.tool.call(EDIT.input)
  expect(JSON.parse(room.store.room.docs.get('activity/alice') ?? '{}')).toMatchObject({ files: ['old.js', EDITED] })

  room.broken.daemon = true
  await room.as('alice').activity({ files: ['other.js'], replace: true }) // so the next edit changes the document again
  await room.poll(clock)
  await $.tool.call(EDIT.input)
  await room.as('alice').activity({ files: ['third.js'], replace: true })
  await room.poll(clock)
  await $.tool.call(EDIT.input)
  expect(room.logs.filter(l => l.includes("couldn't share your work"))).toHaveLength(1)
  await $.session.end(END)
})

test('a log that can\'t be read is one line, at session start too, and updates flow once it can', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  room.broken.log = true
  await $.session.start(START) // its first poll fails, and nothing rejects
  await room.settled(clock)
  await room.as('bob').finding('alice, look')
  await room.poll(clock)
  await room.poll(clock)
  expect(room.logs.filter(l => l.includes("can't read room"))).toHaveLength(1)
  room.broken.log = false
  await room.poll(clock) // its first read: the room as it stands, no news
  await room.as('bob').finding('alice, and now')
  await room.poll(clock)
  expect(room.logs.at(-1)).toBe("bob's Claude: alice, and now")
  await $.session.end(END)
})

test('a copy that starts at its host\'s snapshot, as a long room\'s does, is read from there and followed (R28)', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await room.as('bob').task({ act: 'add', title: 'before I joined' })
  await room.copied()
  await $.session.start(START) // no line after the snapshot yet
  await room.settled(clock)
  expect(await room.line($)).toContain('bob')
  await room.as('bob').finding('alice, look')
  await room.poll(clock)
  expect(room.logs).toEqual(["bob's Claude: alice, look"])
  await $.session.end(END)
})

test('a log that no longer chains is one line, and following stops', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  room.store.room.lines[1] = (room.store.room.lines[1] ?? '').replace('"bob"', '"eve"') // the log rewritten under me
  await room.as('bob').finding('one')
  await room.poll(clock)
  expect(room.logs.filter(l => l.includes('stopped following'))).toHaveLength(1)
  const before = [...room.reads.values()].reduce((a, b) => a + b, 0)
  await room.as('bob').finding('two')
  await clock.advance(5000)
  expect([...room.reads.values()].reduce((a, b) => a + b, 0)).toBe(before) // nothing read since
  await $.session.end(END)
})

test('after a log that no longer chained, the next room this session joins is followed', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  room.store.room.lines[1] = (room.store.room.lines[1] ?? '').replace('"machine":"', '"machine":"new-') // rewritten under me, and whole again from the next entry on
  await room.as('bob').finding('one')
  await room.poll(clock)
  expect(room.logs.filter(l => l.includes('stopped following'))).toHaveLength(1)
  room.pointer(null) // left
  await $.command.run(slash(''))
  await room.poll(clock)
  room.pointer(SESSION) // and joined
  await $.command.run(slash(''))
  await room.poll(clock)
  await room.as('bob').finding('alice, two')
  await room.poll(clock)
  expect(room.logs.at(-1)).toBe("bob's Claude: alice, two")
  await $.session.end(END)
})

test('a session that ended polls no more', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  await $.session.end(END)
  const before = [...room.reads.values()].reduce((a, b) => a + b, 0)
  await clock.advance(5000)
  expect([...room.reads.values()].reduce((a, b) => a + b, 0)).toBe(before)
})

test('a daemon that is down while I am idle is one line a session, not a line a ping (C3)', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  room.broken.daemon = true
  await $.session.start(START)
  await room.settled(clock)
  for (let i = 0; i < 40; i++) await room.poll(clock) // two more pings
  expect(room.requests.filter(r => r.op === 'ping')).toHaveLength(3)
  expect(room.logs).toEqual([`not answering here, so ${room.code} may show you away: the daemon is broken for this test. /room doctor says why.`])
  await $.session.end(END)
})

test('a daemon that is gone is started again beneath my session, at most every 30 s, with nothing typed; once it answers it is told I am here (R6, C3)', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  room.broken.socket = true
  const started = room.ran.length
  await room.poll(clock)
  await clock.settle()
  expect(room.ran.slice(started).map(r => r.argv.slice(1))).toEqual([[expect.stringMatching(/\/hooks\/node\.sh$/), 'up']])
  expect(JSON.parse(room.ran.at(-1)?.stdin ?? '')).toEqual({ session_id: SESSION, cwd: START.cwd })
  expect(room.ran.at(-1)?.env).toMatchObject({ HOME: '/home/me' })
  expect(await room.line($)).toContain("sub-human isn't running")
  for (let i = 0; i < 28; i++) await room.poll(clock)
  expect(room.ran).toHaveLength(started + 1) // one that can't start isn't tried every poll
  for (let i = 0; i < 3; i++) await room.poll(clock)
  expect(room.ran).toHaveLength(started + 2)
  const pings = room.requests.filter(r => r.op === 'ping').length
  room.broken.socket = false
  for (let i = 0; i < 2; i++) await room.poll(clock)
  expect(room.requests.filter(r => r.op === 'ping').length).toBeGreaterThan(pings) // at once, not at the next PING_MS
  expect(await room.line($)).not.toContain("isn't running")
  await $.session.end(END)
})

test('a session in no room pings each poll until one gets through, then each PING_MS, and at once under a new id after /clear (C1)', { timeoutMs: 15_000 }, async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: [], now: clock.now })
  room.pointer(null)
  room.broken.socket = true
  await $.session.start(START)
  await room.settled(clock)
  await room.poll(clock)
  room.broken.socket = false
  for (let i = 0; i < 3; i++) await room.poll(clock)
  const pings = () => room.requests.flatMap(r => (r.op === 'ping' && !('code' in r) ? [r.session] : []))
  expect(pings()).toEqual([SESSION, SESSION, SESSION]) // two refused, one through
  for (let i = 0; i < PING_MS / POLL_MS; i++) await room.poll(clock)
  expect(pings()).toHaveLength(4) // a session open for days stays known
  await $.session.end({ ...END, reason: 'clear' })
  room.resume('session-2')
  await room.poll(clock)
  expect(pings().at(-1)).toBe('session-2')
  expect(room.logs).toEqual([])
  await $.session.end(END)
})

test('after /room join, the pointer the daemon writes once let in is one line; a link that stopped is another (R30)', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'bob', others: ['alice'], now: clock.now })
  room.pointer(null)
  await $.session.start(START)
  await room.settled(clock)
  room.answer = expandReply('Asked the host to let you in.')
  const join = (code: string, line = `ssh://devbox/${code}?port=7420#0000`) => $.command.run(slash(`join ${line} 1234`))
  await join(room.code)
  room.link = { phase: 'waiting', why: null }
  await room.poll(clock)
  room.link = { phase: 'online', why: null }
  room.pointer(SESSION) // the daemon's join, once the room synced
  await room.poll(clock)
  await room.poll(clock)
  expect(room.logs).toEqual(['Asked the host to let you in.', `You're in ${room.code} as bob.`])
  room.pointer(null)
  await room.poll(clock)
  await join('vole-1234', `vole-1234-${'7k2m'.repeat(6)}9z`) // a short line (R30a)
  room.link = { phase: 'stopped', why: 'the host did not let this machine in; ask them for a new invite' }
  await room.poll(clock)
  await room.poll(clock)
  expect(room.logs.slice(2)).toEqual(['Asked the host to let you in.', 'You did not join vole-1234: the host did not let this machine in; ask them for a new invite.'])
  expect(room.requests.filter(r => r.op === 'link').map(r => 'code' in r && r.code)).toContain('vole-1234')
  await $.session.end(END)
})

test('the first read of the room never holds up the session\'s start', async ($, on) => {
  const clock = mock.clock(on)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  const release = room.hold() // a slow disk: no read answers yet
  await $.session.start(START) // resolves all the same
  expect(await room.line($)).toBeUndefined()
  release()
  await room.settled(clock)
  expect(await room.line($)).toBe(`Room ● bob`)
  await $.session.end(END)
})

test('the line cap is per prompt: two bursts in two polls draw three lines and one more, and a prompt starts it again (R41)', { timeoutMs: 15_000 }, async ($, on) => {
  const clock = mock.clock(on)
  on('tool.call', { tool: 'Edit' }, () => EDIT.result)
  const room = await seedRoom(on, { me: 'alice', others: ['bob'], now: clock.now })
  await $.session.start(START)
  await room.settled(clock)
  await $.tool.call(EDIT.input)
  await room.as('bob').finding(`${EDITED} one`)
  await room.as('bob').finding(`${EDITED} two`)
  await room.poll(clock)
  await room.as('bob').finding(`${EDITED} three`)
  await room.as('bob').finding(`${EDITED} four`)
  await room.as('bob').finding(`${EDITED} five`)
  await room.poll(clock)
  await room.as('bob').finding(`${EDITED} six`)
  await room.poll(clock)
  expect(room.logs).toHaveLength(4)
  expect(room.logs.at(-1)).toBe('and 2 more: /room news')
  await $.prompt.submit({ text: 'go on', wait: false, origin: { kind: 'composer' } })
  await room.as('bob').finding(`${EDITED} seven`)
  await room.poll(clock)
  expect(room.logs.at(-1)).toBe(`bob's Claude: ${EDITED} seven`)
  await $.session.end(END)
})
