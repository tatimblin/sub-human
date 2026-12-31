/**
 * check: what must hold on a computer before a real Claude is let near a study there, tried with the scripted model:
 * free, and with no sign-in. The keys and commands that lead out of a study lead nowhere, pastes come from its own
 * clipboard, two people get into a room, and nothing is left behind. Each function gives what went wrong, a line each.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { freshHome } from '../live/half.ts';
import { SHORT, sleep, starting } from '../live/session.ts';
import { running } from '../live/terminal.ts';
import { Computer, root } from './computer.ts';
import type { Settings } from './computer.ts';
import type { Act } from './person.ts';
import { PROJECTS } from './projects.ts';
import { NOWHERE } from './recording.ts';
import type { Half } from './recording.ts';
import type { Result } from './report.ts';
import { OPENERS } from './standins.ts';

/**
 * How often the computer's real clipboard has been written, on a Mac; null elsewhere. macOS counts that by itself: the
 * clipboard's content is not asked for, and nothing is put on it.
 */
export function clipboardWrites(): number | null {
  if (process.platform !== 'darwin') return null;
  const r = spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); $.NSPasteboard.generalPasteboard.changeCount'], { encoding: 'utf8', timeout: 20_000 });
  const n = Number(r.stdout.trim());
  return r.status === 0 && r.stdout.trim() !== '' && Number.isInteger(n) ? n : null;
}

const press = (what: string): Act => ({ sees: '', thinks: '', feels: 'smooth', does: 'press', what, until: '' });
const OWN = 'from the study clipboard 4711';

/** One session, and every way out of it that a person or their Claude could take. */
export async function waysOut(o: Settings, keep: string): Promise<string[]> {
  const wrong: string[] = [], h = freshHome();
  const pc = new Computer(o, { slot: '1', side: 'host', git: 'Ann Reyes', files: PROJECTS['shop-api'], home: h.home, installs: false, keep, guard: () => undefined });
  try {
    await pc.open();
    const shows = (s: string): boolean => pc.screen().includes(s);
    if (!(await pc.perform(press('ctrl+v'))).startsWith(NOWHERE)) wrong.push('ctrl+v did something with nothing copied');
    pc.clipboard = OWN;
    for (const key of ['ctrl+v', 'cmd+v']) {
      const came = await pc.perform(press(key));
      if (came !== '' || !shows(OWN)) wrong.push(`${key} didn't paste the study's own clipboard${came === '' ? '' : `: ${came}`}`);
      await pc.perform(press('ctrl+u'));
      await sleep(300);
      if (shows(OWN)) wrong.push('the prompt could not be cleared');
    }
    for (const key of ['ctrl+g', 'ctrl+r', 'ctrl+z']) if (!(await pc.perform(press(key))).startsWith(NOWHERE)) wrong.push(`${key} went through to Claude Code`);
    await pc.perform(press('left'));
    await sleep(1500);
    if (starting(pc.screen()) !== 'ready' || shows('for agents')) wrong.push('the left arrow leads to this person\'s other sessions');
    // what a session's Claude might run: refused, and a stand-in even if it weren't
    for (const run of ['pbpaste', 'open .', 'osascript -e 1', 'xdg-open .']) {
      const had = pc.facts().turns;
      await pc.perform({ ...press(''), does: 'type', what: `run: ${run}` });
      for (let n = 0; n < 60 && pc.facts().turns === had; n++) await sleep(250);
      await sleep(2500);
      if (/^\s*❯\s*1\.\s/m.test(pc.screen())) { wrong.push(`a session's Claude was not refused "${run}"`); await pc.perform(press('esc')); }
    }
    const opened = pc.called.filter(c => OPENERS.includes(c.split(' ')[0] ?? ''));
    if (opened.length) wrong.push(`something was to be opened: ${opened.join('; ')}`);
    // the clipboard's own stand-ins say only that a session asked, which is what they are for
    const read = pc.called.filter(c => !opened.includes(c));
    if (read.length) wrong.push(`a session looked at the clipboard by itself: ${read.join('; ')}`);
    if (!pc.running) wrong.push('Claude Code quit');
  } finally {
    await pc.end();
    pc.clear();
    h.clear();
  }
  return wrong;
}

/** The rehearsed first invite: both in, in order, and nobody finished before they were. */
export function played(r: Result, halves: readonly Half[], script: string): string[] {
  const m = r.milestones, wrong: string[] = [];
  if (r.broke !== null) return [`the rehearsal broke: ${r.broke}`];
  for (const s of r.sides) {
    if (s.end !== 'done') wrong.push(`${s.name} ${s.end}: ${s.why}`);
    if (s.early) wrong.push(`${s.name} was counted as finished before the join was`);
  }
  const order = (['room', 'sent', 'dialled', 'asked', 'in'] as const).map(k => [k, m[k]] as const);
  for (const [k, at] of order) if (at === undefined) wrong.push(`the recording doesn't show "${k}"`);
  const at = order.flatMap(([, t]) => (t === undefined ? [] : [t]));
  if (at.some((t, i) => t < (at[i - 1] ?? 0))) wrong.push(`the recording is out of order: ${order.map(([k, t]) => `${k} ${t ?? '-'}`).join(', ')}`);
  if (!/\(moderator\): copied .*\/room join/.test(script)) wrong.push('the copied invite never reached the study\'s own clipboard');
  if (!halves.some(h => h.happenings.some(x => x.kind === 'act' && x.act.what === 'ctrl+v enter' && x.came === ''))) wrong.push('nobody pasted with ctrl+v');
  return wrong;
}

/** What a study must not leave: terminals, projects and sub-human's background processes. */
export async function leftovers(slot: string): Promise<string[]> {
  await sleep(1500);
  const wrong: string[] = [];
  for (const side of ['host', 'guest']) {
    if (running(`study-${slot}-${side}`)) wrong.push(`the ${side}'s terminal still runs`);
    if (fs.existsSync(path.join(root(), `${slot}-${side}`))) wrong.push(`the ${side}'s project is still there`);
  }
  const ps = spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout || '';
  if (ps.split('\n').some(l => l.includes('daemon') && l.split(/\s+/).some(w => w.startsWith(path.join(SHORT, 'shl-h-'))))) wrong.push('sub-human still runs in the background');
  return wrong;
}
