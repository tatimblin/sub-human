/**
 * plugin: the plugin under test, copied out of wherever it is (a commit, branch or tag of this repo, or another
 * checkout's folder) into a throwaway folder. The scenarios and the scoring always come from the checkout this script
 * is in, so nothing a version changes can change how it is judged; the result names both by hash.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { REPO } from '../lib/paths.ts';
import { field, text } from './transcript.ts';

const WHERE = 'plugin/sub-human';
// written by Claude Code beside a module it loads from a folder; no part of the plugin
const GENERATED = new Set(['node_modules', 'tsconfig.json', path.join('.claude-plugin', 'types')]);

export interface Version { label: string, ref: string, commit: string | null, version: string, hash: string, dir: string }

/** The files under dir and what they hold, as one short hash; the same files give the same hash on any computer. */
export function hashOf(dir: string, keep: (rel: string) => boolean = () => true): string {
  const h = createHash('sha256');
  const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).map(f => f.split(path.sep).join('/')).filter(keep).sort();
  for (const f of files) {
    const at = path.join(dir, f);
    if (fs.statSync(at).isFile()) h.update(`${f}\0`).update(fs.readFileSync(at)).update('\0');
  }
  return h.digest('hex').slice(0, 12);
}

/** What judges: this script and everything under scripts/live, as this checkout holds them now. */
export const judgeHash = (): string =>
  hashOf(path.join(REPO, 'scripts'), f => f === 'live.ts' || /^live\/(?!results\/).+\.ts$/.test(f));

const git = (...args: string[]): string | null => {
  const r = spawnSync('git', ['-C', REPO, ...args], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

/** Copy the plugin of `ref` into `into`: a folder that holds a checkout (or the plugin itself), else a git ref. */
export function take(label: string, ref: string, into: string): Version | { error: string } {
  const dir = path.join(into, label);
  let commit: string | null = null;
  const folder = path.resolve(ref);
  if (fs.existsSync(folder) && fs.statSync(folder).isDirectory()) {
    const from = [path.join(folder, WHERE), folder].find(d => fs.existsSync(path.join(d, '.claude-plugin', 'plugin.json')));
    if (from === undefined) return { error: `${ref} holds no sub-human plugin` };
    fs.cpSync(from, dir, { recursive: true, filter: f => !GENERATED.has(path.relative(from, f)) });
  } else {
    commit = ref.startsWith('-') ? null : git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    if (commit === null) return { error: `${ref} is no folder here and no commit, branch or tag git knows; git fetch first?` };
    fs.mkdirSync(dir, { recursive: true });
    const tar = spawnSync('git', ['-C', REPO, 'archive', '--format=tar', `${commit}:${WHERE}`], { maxBuffer: 256 * 1024 * 1024 });
    const out = tar.status === 0 ? spawnSync('tar', ['-xf', '-', '-C', dir], { input: tar.stdout }) : tar;
    if (out.status !== 0) return { error: `can't take ${WHERE} from ${ref}: ${out.stderr.toString().trim()}` };
  }
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), 'utf8'));
  return { label, ref, commit, version: text(field(manifest, 'version')) || 'unknown', hash: hashOf(dir), dir };
}
