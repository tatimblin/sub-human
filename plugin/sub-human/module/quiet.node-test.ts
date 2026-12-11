// The one speaker: Claude Code draws every `$.ui.log` line under the plugin's name (contract status-line), so no line
// the module logs leads with it again ("sub-human: sub-human: …"). A prompt's drop reason and the context for Claude
// get no name from Claude Code and keep theirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DIR = import.meta.dirname;
const LED = /(?:\$\.ui\.log|\bsay)\(\s*['"`]sub-human\b/g;

test('no line the module logs starts with the plugin\'s name, which Claude Code already puts before it', () => {
  const led = fs.readdirSync(DIR).filter(f => f.endsWith('.ts') && !/test\.ts$/.test(f)).flatMap(f => {
    const src = fs.readFileSync(path.join(DIR, f), 'utf8');
    return [...src.matchAll(LED)].map(m => `${f}:${src.slice(0, m.index).split('\n').length}`);
  });
  assert.deepEqual(led, []);
});
