#!/usr/bin/env node
/**
 * aptitude: readies scripts/aptitude/ for `aptitude run` (docs/TESTING.md §9). It writes the two plugin files that say
 * the rule under test again without it, cut from the code as it stands, so the test never drifts from what the plugin
 * says. Run it before `--without-context`, and again after changing either file. It runs no model.
 *
 *   node scripts/aptitude.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN, REPO } from './lib/paths.ts';

export interface Cut { file: string, rule: RegExp, left: string }
/** Where the plugin says how to answer a colleague's Claude, and what stays in its place. */
export const CUTS: readonly Cut[] = [
  { file: 'core/mechanics.ts', rule: /^ +`- Answer a colleague's Claude .*`,\n/gm, left: '' },
  { file: 'module/tools.ts', rule: / To answer a '\n +\+ 'colleague\\'s Claude, use SendMessage instead\.'/g, left: "'" },
];

/** A source without the rule; an error unless it holds the rule exactly once. */
export function cut(src: string, { file, rule, left }: Cut): string {
  const n = src.match(rule)?.length ?? 0;
  if (n !== 1) throw new Error(`${file} says the rule ${n} times where scripts/aptitude.ts looks for it; its CUTS need the new words`);
  return src.replace(rule, () => left);
}

if (import.meta.main) {
  const dir = path.join(REPO, 'scripts', 'aptitude', 'without');
  fs.mkdirSync(dir, { recursive: true });
  for (const c of CUTS) fs.writeFileSync(path.join(dir, path.basename(c.file)), cut(fs.readFileSync(path.join(PLUGIN, c.file), 'utf8'), c));
  console.log(`wrote ${CUTS.map(c => `without/${path.basename(c.file)}`).join(' and ')}: ${path.relative(process.cwd(), dir) || '.'}`);
}
