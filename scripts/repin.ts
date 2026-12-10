#!/usr/bin/env node
/**
 * repin: move the pinned Claude Code (core/cc/contract.json `probed`) to another version in one step. No model calls.
 *
 *   npm run repin -- X.Y.Z
 *
 * 1. `probed` becomes X.Y.Z (the one line changed in contract.json).
 * 2. npm run typings: typings/ from that binary (installed by scripts/lib/claude-bin.ts on first use).
 * 3. npm run probe: every contract entry on it. A failure is printed and left for a person to fix in contract.json.
 *
 * The recorded fixtures stay as they are (index.json names the version they were recorded on); re-recording costs model
 * calls, so it is its own step: node scripts/record-fixtures.ts, then node scripts/kit-fixtures.ts. Then npm test, a
 * version bump and a CHANGELOG entry. Exits 1 when a step fails, 2 on bad arguments.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN, REPO } from './lib/paths.ts';

export const CONTRACT: string = path.join(PLUGIN, 'core', 'cc', 'contract.json');

/** contract.json's text with `probed` set to version, nothing else touched; or why it can't be. */
export function setProbed(text: string, version: string): { text: string } | { error: string } {
  if (!/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(version)) return { error: `not a version: ${version} (X.Y.Z)` };
  const line = /^ "probed": "[^"]*",$/m;
  if (!line.test(text)) return { error: 'contract.json has no top-level "probed" line' };
  return { text: text.replace(line, ` "probed": "${version}",`) };
}

function step(name: string, script: string): boolean {
  process.stdout.write(`repin: ${name}\n`);
  return spawnSync('npm', ['run', '--silent', script], { cwd: REPO, stdio: 'inherit' }).status === 0;
}

function main(argv: string[]): number {
  const [version, ...rest] = argv;
  if (version === undefined || rest.length) { process.stderr.write('repin: usage: npm run repin -- X.Y.Z\n'); return 2; }
  const set = setProbed(fs.readFileSync(CONTRACT, 'utf8'), version);
  if ('error' in set) { process.stderr.write(`repin: ${set.error}\n`); return 2; }
  fs.writeFileSync(CONTRACT, set.text);
  if (!step(`typings from Claude Code ${version}`, 'typings')) return 1;
  if (!step('probe', 'probe')) { process.stderr.write('repin: fix the failed entries in contract.json, then npm run probe\n'); return 1; }
  process.stdout.write(`repin: pinned ${version}. Next: npm test, a version bump and a CHANGELOG entry; re-record fixtures if they need it.\n`);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
