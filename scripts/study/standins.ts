/**
 * standins: a study's own copies of the programs through which Claude Code, a plugin or a command in a session would
 * reach the rest of someone's computer: the clipboard, the browser, an editor, a notification. They are found first
 * on a session's PATH, keep the clipboard in a file, and open nothing. What was called is noted beside them.
 *
 * They are the second line. On a Mac, Claude Code can also read the clipboard with no program at all, and does so when
 * ctrl+v reaches it, so that key never does: the study pastes from its own clipboard instead (computer.ts).
 */
import fs from 'node:fs';
import path from 'node:path';

const COPY = ['pbcopy', 'wl-copy', 'clip.exe'], PASTE = ['pbpaste', 'wl-paste'], EITHER = ['xclip', 'xsel'];
export const OPENERS = ['open', 'xdg-open', 'gio', 'wslview', 'osascript', 'code', 'cursor', 'subl', 'notify-send', 'terminal-notifier', 'say', 'afplay', 'screencapture', 'powershell.exe'];
/** Everything that is replaced; nothing here is what Claude Code signs in with (`security`). */
export const REPLACED: readonly string[] = [...COPY, ...PASTE, ...EITHER, ...OPENERS];
/** Stands for an editor and a browser, where a program is named by the environment. */
const NOTHING = 'opens-nothing';

const quoted = (s: string): string => `'${s.replaceAll('\'', '\'\\\'\'')}'`;

export interface Standins { env: NodeJS.ProcessEnv, copied(): string, called(): string[] }

export function standins(dir: string): Standins {
  const board = path.join(dir, 'copied'), log = path.join(dir, 'called');
  const note = `echo "\${0##*/} $*" >> ${quoted(log)}`;
  const put = (name: string, body: string): void => { fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 }); };
  // text only: asked for a picture or for what kinds there are, a clipboard with text in it has no picture
  const read = `${note}\ncase "$*" in *image*) exit 1;; *list-types*|*TARGETS*) echo UTF8_STRING; exit 0;; esac\ncat ${quoted(board)} 2>/dev/null`;
  for (const c of COPY) put(c, `cat > ${quoted(board)}`);
  for (const c of PASTE) put(c, read);
  for (const c of EITHER) put(c, `case " $* " in *" -o"*|*" --output"*) ;; *) cat > ${quoted(board)}; exit 0;; esac\n${read}`);
  for (const c of [...OPENERS, NOTHING]) put(c, `${note}\nexit 1`);
  const none = path.join(dir, NOTHING), readFile = (f: string): string => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  return {
    env: { PATH: `${dir}:${process.env.PATH ?? ''}`, EDITOR: none, VISUAL: none, BROWSER: none },
    copied: () => readFile(board),
    called: () => readFile(log).split('\n').filter(l => l !== ''),
  };
}
