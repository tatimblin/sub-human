/**
 * traces: what Claude Code keeps of a session in the person's own config besides its record, and taking out what a
 * session made here left: its prompts in history.jsonl, and what ~/.claude.json remembers of its throwaway folder.
 * Both files are shared with every other session on the computer, so each is changed only under the lock Claude Code
 * itself takes (FILE.lock, a folder), and only by the lines that carry this run's own session ids or folders.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseJson } from '../lib/io.ts';
import { field } from './transcript.ts';

const pause = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** Rewrite a shared file under its lock; false when it couldn't be, and then it is as it was. */
function edit(at: string, change: (was: string) => string | null, ms = 5000): boolean {
  let file: string;
  try { file = fs.realpathSync(at); } catch { return true; } // there is none
  const lock = `${file}.lock`;
  for (const until = Date.now() + ms; ;) {
    try { fs.mkdirSync(lock); break; } catch { if (Date.now() > until) return false; pause(100); }
  }
  const next = `${file}.${process.pid}.new`;
  try {
    for (let n = 0; n < 5; n++) {
      const was = fs.readFileSync(file, 'utf8'), now = change(was);
      if (now === null || now === was) return true;
      fs.writeFileSync(next, now, { mode: fs.statSync(file).mode & 0o777 });
      if (fs.readFileSync(file, 'utf8') === was) { fs.renameSync(next, file); return true; }
    }
    return false;
  } catch { return false; } finally { fs.rmSync(next, { force: true }); fs.rmSync(lock, { recursive: true, force: true }); }
}

/** A session's prompts, out of the history the up arrow and ctrl+r go through. */
export const forgetPrompts = (config: string, id: string): boolean => edit(path.join(config, 'history.jsonl'), was => (was.includes(id)
  ? was.split('\n').filter(l => { if (!l.includes(id)) return true; try { return field(parseJson(l), 'sessionId') !== id; } catch { return true; } }).join('\n') : null));

/** Where Claude Code keeps what it remembers of folders: in the config folder when one is named, else beside ~/.claude. */
export const memoryOf = (named: string | undefined): string => path.join(named ?? os.homedir(), '.claude.json');

/** What is remembered of the folders in `parent`, out of ~/.claude.json; false when it stays. */
export function forgetFolders(file: string, parent: string): boolean {
  return edit(file, was => {
    const all = parseJson<Record<string, unknown>>(was), projects = all.projects;
    if (!projects || typeof projects !== 'object') return null;
    const left = Object.entries(projects).filter(([dir]) => path.dirname(dir) !== parent);
    return left.length === Object.keys(projects).length ? null : JSON.stringify({ ...all, projects: Object.fromEntries(left) }, null, 2);
  });
}

/** Claude Code's own scratch folder for a project, under /tmp. */
export const scratchOf = (cwd: string): string => path.join('/tmp', `claude-${process.getuid?.() ?? 0}`, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
