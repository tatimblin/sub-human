/**
 * ask: one question to a separate Claude, which has no tools, sees nothing but the text it is given, and answers in a
 * set shape. It plays a person (person.ts) or reads a recording (researcher.ts). The model is always the caller's: the
 * study names it once, on its command line.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseJson } from '../lib/io.ts';
import { sessionEnv } from '../live/session.ts';
import { field, text } from '../live/transcript.ts';
import { root } from './computer.ts';

export interface Asker { bin: string, model: string, profile?: string, env?: NodeJS.ProcessEnv }
export interface Answer { value: unknown, usd: number }

const TRIES = 3;

export async function ask(o: Asker, system: string, prompt: string, schema: object, ms = 180_000): Promise<Answer> {
  let why = '', usd = 0;
  for (let n = 0; n < TRIES; n++) {
    const r = await once(o, system, prompt, schema, ms);
    usd += r.usd;
    if (r.value !== null) return { value: r.value, usd };
    why = r.why;
    await new Promise(done => { setTimeout(done, 2000 * (n + 1)); });
  }
  throw new Error(`a Claude gave no usable answer: ${why}`);
}

function once(o: Asker, system: string, prompt: string, schema: object, ms: number): Promise<{ value: unknown, usd: number, why: string }> {
  const args = ['-p', '--model', o.model, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
    '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--system-prompt', system];
  return new Promise(done => {
    const env = { ...sessionEnv(process.env, path.join(os.tmpdir(), 'no-sub-human'), null), ...(o.profile !== undefined && { CLAUDE_CONFIG_DIR: o.profile }), ...o.env };
    // a folder among the study's own, so Claude Code's notes on it are taken out with the rest (computer.ts)
    const cwd = path.join(root(), 'thinks');
    fs.mkdirSync(cwd, { recursive: true, mode: 0o700 });
    const child = spawn(o.bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], timeout: ms });
    let out = '', err = '';
    child.stdout.on('data', (d: Buffer) => { out += d.toString(); });
    child.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    child.on('error', x => { done({ value: null, usd: 0, why: x.message }); });
    child.on('close', () => {
      let got: unknown = null;
      try { got = parseJson(out); } catch { /* said below */ }
      const cost = field(got, 'total_cost_usd');
      const value = field(got, 'structured_output') ?? null;
      done({ value, usd: typeof cost === 'number' ? cost : 0, why: (text(field(got, 'result')) || err || out || 'it said nothing').trim().slice(0, 300) });
    });
    child.stdin.end(prompt);
  });
}
