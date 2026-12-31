/**
 * experiment: one situation, played once by two people at two computers, from two empty terminals to two halves of a
 * recording. The moderator here only sets the scene, keeps the clock and the limits, and does the few things a
 * situation says happen by themselves (a call, a laptop that sleeps). It never helps anyone.
 *
 * Both sides pass chat messages and marks through a mailbox, so the same code plays both on one computer, each with a
 * sub-human home of its own, or one side on each of two.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseJson } from '../lib/io.ts';
import { freshHome, SHORT_INVITE, inviteIn, joinRoom, line, marks, openRoom, other } from '../live/half.ts';
import type { Mailbox } from '../live/mailbox.ts';
import type { Side } from '../live/scenario.ts';
import { Failed, Void, daemonsOf, sleep, stopDaemon } from '../live/session.ts';
import { spawnSync } from 'node:child_process';
import { Computer, root } from './computer.ts';
import type { Look, Settings } from './computer.ts';
import { PEOPLE } from './people.ts';
import type { Who } from './people.ts';
import { mind } from './person.ts';
import type { Act, Mind, View } from './person.ts';
import { factsIn } from './plans.ts';
import { PROJECTS } from './projects.ts';
import { hasInvite, joining, milestones } from './recording.ts';
import type { Half, What } from './recording.ts';
import { added, card, passage, still, working } from './screen.ts';
import { situation } from './situations.ts';
import type { Card, SituationName } from './situations.ts';

export interface Experiment {
  id: number; situation: SituationName; host: Who; guest: Who;
  /** The permission mode and the terminal's size, when not the study's own. */
  mode?: string; columns?: number; look?: Look;
  /** For a follow-up: goals in place of the situation's, and what the researchers are to look at. */
  goals?: Partial<Record<Side, string>>; question?: string;
}
export interface Playing extends Settings {
  slot: string; out: string; page: string;
  /** Both sides here, or one side on each of two computers. */
  apart: boolean;
  /** Added to this side's clock, in ms, to give the host's. */
  skew: number;
  /** Throws once the study has used what it may. */
  guard(): void;
  /** This experiment's use so far, whenever asked. */
  meter(usd: () => number): void;
  minds?: Partial<Record<Side, Mind>>;
}

/** Steps a person may take, unless the situation gives more. */
const STEPS = 34, LOOK = 700, AGAIN = 5;
/** How long a join that someone set off and turned away from is watched to its end. */
const LATE = 90_000;
const SETUP = 180_000;

/** The question a card on the screen asks: the lines above its choices. */
export function asked(screen: string): string {
  const lines = screen.split('\n'), at = lines.findIndex(l => /^\s*❯?\s*1\.\s/.test(l));
  if (at < 0) return '';
  const above: string[] = [];
  for (let i = at - 1; i >= 0 && above.length < 6; i--) {
    const l = (lines[i] ?? '').trim();
    if (/^[─━╌]{5,}/.test(l)) break;
    if (l !== '') above.unshift(l);
  }
  return above.join(' ').replace(/^Ask · \w+ /, '').slice(0, 400);
}

/** Which way something was copied, and whether a link in it came out whole: what a terminal marks keeps its line ends. */
export function howCopied(does: Act['does'], look: Look, got: string): string {
  const way = does === 'copy_chat' ? 'from the chat' : does !== 'copy' ? 'with sub-human\'s button'
    : look === 'classic' ? 'marked on the screen, copied by the terminal' : 'marked on the screen, copied by Claude Code';
  const link = /(?:iroh|https|ssh):\/\/[^]*/.exec(got)?.[0] ?? /\/room join\s+([^]*)/.exec(got)?.[1] ?? '';
  return `${way}${/^\S+#[0-9a-z]{77}\b/.test(link) || new RegExp(`^${SHORT_INVITE}\\b`).test(link) ? '' : /^\S+\n\s*\S/.test(link) ? '; a line end is inside the link' : '; the link isn\'t whole'}`;
}

const homes = (): string => path.join(root(), 'iroh');
/** iroh's download, kept from the first time, for people who have used sub-human before. */
function warm(home: string): void { if (fs.existsSync(homes())) fs.cpSync(homes(), path.join(home, 'iroh'), { recursive: true }); }
function keepWarm(home: string): void {
  const got = path.join(home, 'iroh');
  if (fs.existsSync(got) && !fs.existsSync(homes())) { fs.mkdirSync(root(), { recursive: true, mode: 0o700 }); fs.cpSync(got, homes(), { recursive: true }); }
}

/** Make every open invite of a home one that ran out an hour ago; its daemon starts afresh and reads that. */
async function expire(home: string): Promise<void> {
  stopDaemon(home);
  const up = (): boolean => daemonsOf(spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout || '', home).length > 0;
  for (let n = 0; n < 20 && up(); n++) await sleep(100);
  const file = path.join(home, 'host.json');
  const s: unknown = parseJson(fs.readFileSync(file, 'utf8'));
  if (!s || typeof s !== 'object' || !('invites' in s) || !Array.isArray(s.invites)) throw new Void('no invite to let expire');
  const invites = s.invites.map((i: unknown): unknown => (i && typeof i === 'object' ? { ...i, expiresAt: Date.now() - 3_600_000 } : i));
  fs.writeFileSync(file, JSON.stringify({ ...s, invites }));
}

/** One side of an experiment. `home` is shared by both when the two share a computer. */
export async function playSide(o: Playing, x: Experiment, side: Side, box: Mailbox, home: string): Promise<Half> {
  const s = situation(x.situation), who = PEOPLE[x[side]], mate = PEOPLE[x[other(side)]];
  const base = s.cards[side], you: Card = { ...base, goal: (x.goals?.[side] ?? base.goal).replaceAll('{HOST}', PEOPLE[x.host].name).replaceAll('{GUEST}', PEOPLE[x.guest].name) };
  const alone = s.alone === true;
  const half: Half = { side, name: who.name, end: 'ran out', why: '', happenings: [], turns: 0, tokens: 0, usd: { claude: 0, person: 0 }, broke: null };
  if (alone && side === 'guest') return { ...half, end: 'alone' };
  const { tell, hear } = marks(box, x.id, side, o.guard);
  const put = (name: string, t: string): Promise<void> => box.put(`x${x.id}.${side}.${name}`, t);
  const get = (name: string): Promise<string | null> => (alone ? Promise.resolve(null) : box.get(`x${x.id}.${other(side)}.${name}`));
  const pc = new Computer({ ...o, mode: x.mode ?? o.mode, columns: x.columns ?? o.columns, look: x.look ?? o.look }, {
    slot: o.slot, side, git: s.nameless === side ? null : who.git, files: PROJECTS[base.project], home, installs: s.installs === side, keep: o.out, guard: o.guard });
  o.meter(() => pc.facts().usd + half.usd.person);

  let began = Date.now();
  const now = (): number => Date.now() - began;
  const note = (what: What, at = now()): void => { half.happenings.push({ at, side, ...what }); };
  const chat: { from: string, text: string }[] = [];
  let heard = 0, sent = 0, drawn = 0, known = 0, finished: number | null = null, shown = '', was = '', carded = '', cut = false, told = false;
  const news: string[] = [];
  const fired = new Set<number>();
  let awake: Promise<void> | null = null, back = 0;
  const midway = (): boolean => joining(half.happenings.flatMap(h => (h.kind === 'line' ? [h.text] : [])));

  /** Look at everything that may have changed, and write it down. */
  const look = async (): Promise<void> => {
    for (let t = await get(`chat.${heard}`); t !== null; t = await get(`chat.${heard}`)) { heard++; chat.push({ from: mate.name, text: t }); news.push(`${mate.name} wrote to you.`); }
    if (awake) return;
    const lines = pc.facts().lines;
    for (const l of lines.slice(drawn)) note({ kind: 'line', text: l.text });
    drawn = lines.length;
    const facts = s.plans === true ? factsIn(home) : [];
    for (const fact of facts.slice(known)) note({ kind: 'room', fact });
    known = Math.max(known, facts.length);
    const screen = pc.screen(), calm = still(screen);
    if (calm === was && calm !== still(shown)) { const more = added(shown, screen); if (more.length) note({ kind: 'screen', lines: more }); shown = screen; }
    was = calm;
    const q = card(screen) ? asked(screen) : '';
    if (q !== '' && q !== carded) note({ kind: 'card', text: q });
    carded = q;
    const seen = milestones(half.happenings);
    for (const [i, e] of (s.events ?? []).entries()) {
      // news of a plan comes to someone who believes it is settled too, whatever the room says
      const at = seen[e.when] ?? (e.do === 'news' ? finished ?? undefined : undefined);
      if (fired.has(i) || e.side !== side || at === undefined || now() < at + e.after * 1000) continue;
      fired.add(i);
      if (e.do === 'news') { note({ kind: 'note', text: `learns: ${e.text}` }); news.push(e.text); continue; }
      if (e.do === 'away') { note({ kind: 'note', text: `away from the computer for ${e.seconds} seconds` }); back = Date.now() + e.seconds * 1000; news.push(e.text); continue; }
      note({ kind: 'note', text: `the computer sleeps for ${e.seconds} seconds` });
      pc.sleep();
      back = Date.now() + e.seconds * 1000;
      awake = sleep(e.seconds * 1000).then(() => { pc.wake(); awake = null; note({ kind: 'note', text: 'the computer is awake again' }); news.push('Your computer had gone to sleep. You woke it up just now.'); });
    }
  };
  /** Keep looking until the screen has settled and, when waiting, something has happened or the time is up. */
  const settle = async (ms: number, waiting: boolean): Promise<void> => {
    const from = still(pc.screen()), had = news.length, until = Date.now() + ms;
    let last = from, since = Date.now();
    for (;;) {
      await sleep(LOOK);
      await look();
      o.guard();
      const at = still(pc.screen()), t = Date.now();
      if (at !== last) { last = at; since = t; }
      const calm = t - since >= 1400 && !working(pc.screen());
      if (back > t) continue;
      if (t >= until || (calm && (!waiting || at !== from || news.length > had))) return;
    }
  };

  try {
    await pc.open();
    await enter();
    // both begin together, on the host's clock
    if (side === 'guest') { await tell('ready'); began = Number(await hear('begin', SETUP)) - o.skew; } else {
      if (!alone) await hear('ready', SETUP);
      began = Date.now();
      await tell('begin', String(began));
    }
    drawn = pc.facts().lines.length;
    shown = '';
    await play();
  } catch (x_) {
    const why = (x_ instanceof Error ? x_.message : String(x_)).trim();
    half.broke = why;
    await tell('stop', JSON.stringify({ kind: x_ instanceof Failed ? 'failed' : 'void', why })).catch(() => undefined);
  } finally {
    await put('over', '1').catch(() => undefined);
    const f = pc.facts();
    // said after the last look at the screen, so a reader of the script would miss it
    for (const l of f.lines.slice(drawn)) { note({ kind: 'line', text: l.text }); note({ kind: 'note', text: `sub-human said, at the very end: ${l.text}` }); }
    half.turns = f.turns; half.tokens = f.tokens;
    await pc.end();
    half.usd.claude = pc.facts().usd;
    pc.clear();
    keepWarm(home);
  }
  return half;

  /** Set the scene: a room both are in, one the guest has of their own, or an invite that ran out. */
  async function enter(): Promise<void> {
    const names = { host: PEOPLE[x.host].name.toLowerCase(), guest: PEOPLE[x.guest].name.toLowerCase() };
    const again = async (): Promise<void> => {
      await pc.live.type(`/room ${names[side]}`);
      await line(way, pc.live, l => (/You're in /.test(l) ? l : null), '/room went back to no room');
    };
    const way = { side, apart: s.shared !== true, via: o.via, guard: o.guard, names };
    if (s.starts === 'together') {
      warm(home);
      await (side === 'host' ? openRoom(way, pc.live, tell, hear) : joinRoom(way, pc.live, tell, hear));
      // a session of today, in the room of yesterday: nothing of how they got in is on the screen
      await pc.end();
      await pc.open();
      await again();
    }
    if (s.elsewhere && side === 'guest') { warm(home); await pc.live.type(`/room ${names.guest}`); await line(way, pc.live, l => (/opened room/.test(l) ? l : null), '/room opened no room'); }
    if (s.expired) {
      if (side === 'host') {
        warm(home);
        await pc.live.type(`/room ${names.host}`);
        await line(way, pc.live, l => (/opened room/.test(l) ? l : null), '/room opened no room');
        await pc.live.type(`/room invite --${o.via}`);
        const invite = await line(way, pc.live, inviteIn, '/room invite made no invite');
        await pc.end(); // two days later: a new session, back in the room, with the old line nowhere on the screen
        await expire(home);
        await pc.open();
        await again();
        await tell('old', invite);
        chat.push({ from: `${who.name} (you, two days ago)`, text: `Join me here when you have a minute: /room join ${invite}` });
      } else chat.push({ from: `${mate.name} (two days ago)`, text: `Join me here when you have a minute: /room join ${await hear('old', SETUP)}` });
    }
  }

  async function play(): Promise<void> {
    const decide = o.minds?.[side] ?? mind({ bin: o.bin, model: o.model, ...(o.profile !== undefined && { profile: o.profile }) }, who, you, alone ? null : mate.name);
    const before: string[] = [], until = began + s.minutes * 60_000;
    let page: string | null = null, steps = 0, again = 0;
    await settle(6000, false);
    while (Date.now() < until && steps < (s.steps ?? STEPS)) {
      const notes = news.splice(0);
      const v: View = { screen: pc.screen(), chat, copied: pc.clipboard, before, notes, page, seconds: Math.round(now() / 1000) };
      const { act, usd } = await decide(v);
      half.usd.person += usd;
      page = null;
      await look();
      const at = now();
      if (act.does === 'done' || act.does === 'give_up') {
        note({ kind: 'act', act, came: '' }, at);
        half.end = act.does === 'done' ? 'done' : 'gave up';
        half.why = act.what;
        finished ??= at;
        const early = act.does === 'done' && midway();
        if (early) note({ kind: 'note', text: `${who.name} stopped here; sub-human was still getting them into the room` });
        await put('idle', early ? '0' : '1');
        if (alone || act.does === 'give_up' || again >= AGAIN || !await stirred(until)) return;
        again++;
        half.end = 'ran out';
        await put('idle', '0');
        before.push(`- you thought you were finished: ${act.what}`);
        continue;
      }
      steps++;
      const had = pc.clipboard;
      let came = '';
      if (act.does === 'chat') {
        let t = act.what.replaceAll('{paste}', pc.clipboard).trim();
        if (s.cuts && side === 'host' && !cut && hasInvite(t)) { cut = true; t = t.replace(/\S{30,}/, m => m.slice(0, -14)); note({ kind: 'note', text: 'the chat app cut the end off the link' }); }
        if (alone) came = 'nothing happened: nobody is there';
        else { await put(`chat.${sent++}`, t); chat.push({ from: `${who.name} (you)`, text: t }); note({ kind: 'chat', text: t }); }
      } else if (act.does === 'copy_chat') {
        const whole = act.what === '' && act.until === '';
        const got = whole ? chat.findLast(m => !m.from.includes('(you'))?.text : chat.map(m => passage(m.text, act.what, act.until)).findLast(t => t !== null);
        if (got !== undefined && got !== null) pc.clipboard = got; else came = 'nothing happened: those words aren\'t in the chat';
      } else if (act.does === 'read_page') page = o.page;
      else if (act.does === 'wait') came = '';
      else if (awake) came = 'nothing happened: the computer is asleep';
      else came = await pc.perform(act);
      note({ kind: 'act', act, came }, at);
      before.push(`- ${act.does}: ${`${act.what}${act.until === '' ? '' : ` … ${act.until}`}`.slice(0, 160)}${came === '' ? '' : ` (${came})`}`);
      const wait = act.does === 'wait' ? Math.min(60, Math.max(5, Number(/\d+/.exec(act.what)?.[0] ?? 15))) : 0;
      await settle(wait ? wait * 1000 : act.does === 'chat' || act.does === 'read_page' ? 1500 : 9000, wait > 0);
      const c = pc.clipboard;
      if (came === '' && (act.does.startsWith('copy') || c !== had) && (c.includes('/room join') || hasInvite(c))) note({ kind: 'note', text: `copied ${c.replace(/\s+/g, ' ')} [${howCopied(act.does, pc.look, c)}]` });
      if (!alone && !told && await get('over') !== null) { told = true; news.push(`${mate.name} has stopped for today.`); }
    }
    await put('idle', '1');
  }

  /** After "done": whether something new asks for this person again, before both are finished. */
  async function stirred(until: number): Promise<boolean> {
    let calm = 0, open = midway();
    const from = Date.now();
    while (Date.now() < until) {
      await sleep(LOOK);
      await look();
      o.guard();
      // a join under way ends in the recording, whatever they believed when they stopped
      if (open && (!midway() || Date.now() - from > LATE)) {
        if (midway()) note({ kind: 'note', text: `${who.name} still wasn't in ${LATE / 1000} seconds later` });
        open = false;
        await put('idle', '1');
      }
      if (news.length > 0) return true;
      if (carded !== '' && !working(pc.screen())) { news.push('Something on your screen asks you a question.'); return true; }
      if (await get('over') !== null) return false;
      calm = !open && await get('idle') === '1' && !working(pc.screen()) ? calm + 1 : 0;
      if (calm * LOOK > 8000) return false;
    }
    return false;
  }
}

/** Both sides on this computer, each with its own sub-human home, or one between them when they share a computer. */
export async function playBoth(o: Playing, x: Experiment, box: Mailbox): Promise<Half[]> {
  const one = freshHome(), two = situation(x.situation).shared ? one : freshHome();
  try { return await Promise.all([playSide(o, x, 'host', box, one.home), playSide(o, x, 'guest', box, two.home)]); } finally { one.clear(); two.clear(); }
}
