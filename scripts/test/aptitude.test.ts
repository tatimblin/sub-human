// scripts/aptitude.ts: the plugin's files without the rule under test, cut from the code; and the test's prompt is a
// real wake's. aptitude itself runs a model, so nothing here runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runs } from '../../plugin/sub-human/core/deliver.js';
import { datamark } from '../../plugin/sub-human/core/text.js';
import { CUTS, cut } from '../aptitude.ts';
import { PLUGIN, REPO } from '../lib/paths.ts';

test('cut: each file loses the rule and nothing else; a source that says it never, or twice, is refused', () => {
  for (const c of CUTS) {
    const src = fs.readFileSync(path.join(PLUGIN, c.file), 'utf8');
    const out = cut(src, c);
    assert.match(src, /colleague\\?'s Claude[^\n]*SendMessage[^\n]*(?:share post|instead)/);
    assert.doesNotMatch(out, /colleague\\?'s Claude[^\n]*SendMessage[^\n]*(?:share post|instead)/, c.file);
    const lines = src.split('\n'), left = out.split('\n');
    assert.equal(left.length, lines.length - 1, `${c.file}: one line shorter`);
    assert.ok(left.filter(l => !lines.includes(l)).length <= 1, `${c.file}: at most the line it was cut from is changed`);
    assert.throws(() => cut(out, c), /says the rule 0 times/);
    assert.throws(() => cut(src + src, c), /says the rule 2 times/);
  }
});

test('each prompt is word for word what a wake from the Claude it names puts before mine, in the room the fixture opens', () => {
  const at = path.join(REPO, 'scripts', 'aptitude');
  const files = fs.readdirSync(at).filter(f => f.endsWith('.aptitude.yaml')).sort();
  assert.deepEqual(files, ['answer-by-message.aptitude.yaml', 'code-fact.aptitude.yaml', 'hold-back.aptitude.yaml']);
  for (const file of files) {
    const yaml = fs.readFileSync(path.join(at, file), 'utf8');
    const prompt = /^prompt: \|-\n((?:(?: {2}.*)?\n)+)/m.exec(yaml)?.[1]?.replace(/^ {2}/gm, '').trimEnd() ?? '';
    const who = /^\[room heron-4207 · (\w+)'s Claude, to you\]$/m.exec(prompt)?.[1] ?? '';
    assert.ok(who, `${file}: a wake from a colleague's Claude`);
    const text = prompt.split('\n')[2] ?? '';
    const wake = datamark('heron-4207', `${who}'s Claude, to you`, text, { block: true, ask: true });
    // Claude Code's frame around a plugin's prompt (contract wake-frame), as its 2.1.330 sends it to the model
    assert.equal(prompt, `The sub-human plugin sent a message:\n${wake}\n\nThis is how Claude Code surfaces a prompt a plugin submits between turns — it starts this turn in the user's place. Address the message above.`, file);
    assert.equal(runs(text), false, `${file}: one that carries a command or URL would be drawn, not wake my Claude`);
    // the answer goes back to the Claude that asked
    assert.ok(yaml.includes(`^${who}\\\\.heron-4207: `), `${file}: scores a message to ${who}.heron-4207`);
  }
  assert.match(fs.readFileSync(path.join(at, 'fixture', '.claude', 'room.ts'), 'utf8'), /const CODE = 'heron-4207'/);
});
