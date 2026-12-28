/**
 * transcript: what happened in one session, read from the record Claude Code itself keeps of it (one JSON object a
 * line), never from what the plugin says of itself. The fields read here:
 *   system / informational     a line a plugin drew: `sub-human: TEXT`
 *   user                       a prompt, by the person (`origin.kind` human) or by the plugin (a wake); tool results,
 *                              hidden notes (isMeta) and a command's own output are user rows too, and are no prompt
 *   assistant                  one row per block Claude wrote; the rows of one answer share message.id and its usage
 */
import { clip, parseJson, textOf } from '../lib/io.ts';

export const PLUGIN_NAME = 'sub-human';

/** The tokens the model handled. total counts cached ones too, so a warm cache makes no version look cheaper. */
export interface Tokens { input: number, cacheWrite: number, cacheRead: number, output: number, total: number }
export interface Line { at: number, text: string }
export interface Tool { name: string, text: string }
/** One prompt and what Claude did with it. ended: its last word was text, not a tool still to answer. */
export interface Turn { at: number, by: 'person' | 'plugin', prompt: string, said: Line[], tools: Tool[], ended: boolean }
export interface Facts { lines: Line[], turns: Turn[], tokens: Tokens, errors: string[] }

export const field = (o: unknown, k: string): unknown => (o && typeof o === 'object' ? Object.getOwnPropertyDescriptor(o, k)?.value : undefined);
export const text = (o: unknown): string => (typeof o === 'string' ? o : '');
const count = (o: unknown): number => (typeof o === 'number' && Number.isFinite(o) && o >= 0 ? o : 0);
export const list = (o: unknown): unknown[] => (Array.isArray(o) ? o : []);
export const noTokens = (): Tokens => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0 });
export const addTokens = (a: Tokens, b: Tokens): Tokens => ({ input: a.input + b.input, cacheWrite: a.cacheWrite + b.cacheWrite,
  cacheRead: a.cacheRead + b.cacheRead, output: a.output + b.output, total: a.total + b.total });

/** The rows of a transcript; a last line still being written is left out. */
export const rows = (jsonl: string): unknown[] => jsonl.split('\n').flatMap(l => { try { return [parseJson(l)]; } catch { return []; } });

// a command's echo and output are kept as user rows, wrapped in tags like <command-name> and <local-command-stdout>
const NOT_A_PROMPT = /^\s*<(?:command-|local-command-|bash-)/;
const WAKE = /^\s*\[room [^\]\n]+\]/;

function promptOf(row: unknown): string | null {
  if (field(row, 'isMeta') === true || field(row, 'isSidechain') === true) return null;
  const content = field(field(row, 'message'), 'content');
  if (list(content).some(b => field(b, 'type') === 'tool_result')) return null;
  const said = typeof content === 'string' ? content : textOf(content);
  return said.trim() === '' || NOT_A_PROMPT.test(said) ? null : said;
}

/** What the rows from `since` (ms) on show. A turn begun before it is left out whole, its tokens too. */
export function facts(all: readonly unknown[], since = 0): Facts {
  const lines: Line[] = [], turns: Turn[] = [], errors: string[] = [];
  const usage = new Map<string, Tokens>();
  let turn: Turn | null = null;
  for (const row of all) {
    const at = Date.parse(text(field(row, 'timestamp')));
    if (!(at >= since)) continue;
    const type = field(row, 'type');
    if (type === 'system' && field(row, 'subtype') === 'informational') {
      const line = text(field(row, 'content'));
      if (line.startsWith(`${PLUGIN_NAME}: `)) lines.push({ at, text: line.slice(PLUGIN_NAME.length + 2) });
    } else if (type === 'user') {
      const prompt = promptOf(row);
      if (prompt === null) continue;
      const kind = field(field(row, 'origin'), 'kind');
      const by = kind === 'human' ? 'person' : kind === 'plugin' || WAKE.test(prompt) ? 'plugin' : 'person';
      turn = { at, by, prompt, said: [], tools: [], ended: false };
      turns.push(turn);
    } else if (type === 'assistant') {
      const message = field(row, 'message');
      if (field(row, 'isApiErrorMessage') === true) { errors.push(clip(textOf(field(message, 'content')))); if (turn) turn.ended = true; continue; }
      if (!turn && field(row, 'isSidechain') !== true) continue; // the end of a turn begun before `since`
      usage.set(text(field(message, 'id')) || text(field(row, 'uuid')), tokensOf(field(message, 'usage')));
      if (!turn || field(row, 'isSidechain') === true) continue; // a subagent's: its tokens count, its words don't
      for (const b of list(field(message, 'content'))) {
        if (field(b, 'type') === 'text' && text(field(b, 'text')).trim() !== '') { turn.said.push({ at, text: text(field(b, 'text')) }); turn.ended = true; }
        if (field(b, 'type') === 'tool_use') { turn.tools.push({ name: text(field(b, 'name')), text: JSON.stringify(field(b, 'input') ?? {}) }); turn.ended = false; }
      }
    }
  }
  return { lines, turns, errors, tokens: [...usage.values()].reduce(addTokens, noTokens()) };
}

function tokensOf(u: unknown): Tokens {
  const input = count(field(u, 'input_tokens')), cacheWrite = count(field(u, 'cache_creation_input_tokens'));
  const cacheRead = count(field(u, 'cache_read_input_tokens')), output = count(field(u, 'output_tokens'));
  return { input, cacheWrite, cacheRead, output, total: input + cacheWrite + cacheRead + output };
}

/** Facts another computer sent, checked field by field: they are data, so anything else in them is dropped. */
export function parseFacts(raw: unknown): Facts | null {
  const t = field(raw, 'tokens');
  if (!t || !Array.isArray(field(raw, 'turns')) || !Array.isArray(field(raw, 'lines'))) return null;
  const line = (o: unknown): Line => ({ at: count(field(o, 'at')), text: text(field(o, 'text')) });
  const tokens = { input: count(field(t, 'input')), cacheWrite: count(field(t, 'cacheWrite')), cacheRead: count(field(t, 'cacheRead')), output: count(field(t, 'output')) };
  return {
    lines: list(field(raw, 'lines')).map(line),
    turns: list(field(raw, 'turns')).map(o => ({
      at: count(field(o, 'at')), by: field(o, 'by') === 'plugin' ? 'plugin' : 'person', prompt: text(field(o, 'prompt')),
      said: list(field(o, 'said')).map(line), ended: field(o, 'ended') === true,
      tools: list(field(o, 'tools')).map(x => ({ name: text(field(x, 'name')), text: text(field(x, 'text')) })),
    })),
    errors: list(field(raw, 'errors')).map(text),
    tokens: { ...tokens, total: tokens.input + tokens.cacheWrite + tokens.cacheRead + tokens.output },
  };
}
