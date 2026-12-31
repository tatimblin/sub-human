/**
 * rehearsal: --rehearse plays a round with the real Claude Code and the real plugin, but a scripted model in place of
 * Claude: this answers the Messages API on loopback with what the scenario says each side's Claude would do. It costs
 * nothing and needs no sign-in, so it checks this harness, and the plugin's own mechanics; it says nothing about how
 * Claude behaves, and a rehearsal is never compared with a live round.
 */
import http from 'node:http';
import { parseJson, textOf } from '../lib/io.ts';
import { portOf } from './mailbox.ts';
import { field, list, text } from './transcript.ts';

export type Block = { say: string } | { tool: string, input: Record<string, unknown> };
/** What the scripted Claude does next: from the last thing it was told (a prompt, or a tool's answer), its room, and in plan mode the file its plan goes in. */
export type Reply = (now: { last: { kind: 'prompt' | 'tool', text: string }, room: string, planFile: string | null }) => Block[];

// Claude Code sends notes of its own among the messages; a prompt is the last user message that isn't one
const NOTE = /^\s*<(?:system-reminder|command-|local-command-)/;

/** The last prompt or tool answer in a request, and the room's code its notes name. */
export function lastIn(messages: readonly unknown[]): { kind: 'prompt' | 'tool', text: string } {
  for (const m of messages.toReversed()) {
    if (field(m, 'role') !== 'user') continue;
    const content = field(m, 'content');
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : list(content);
    if (blocks.some(b => field(b, 'type') === 'tool_result')) return { kind: 'tool', text: textOf(blocks) };
    const said = blocks.map(b => text(field(b, 'text'))).filter(t => t !== '' && !NOTE.test(t));
    if (said.length) return { kind: 'prompt', text: said.join('\n') };
  }
  return { kind: 'prompt', text: '' };
}

/** The API's streamed events for one answer. */
function events(model: string, blocks: readonly Block[]): [string, object][] {
  const id = `${Date.now()}${Math.random().toString(36).slice(2)}`;
  const stop = blocks.some(b => 'tool' in b) ? 'tool_use' : 'end_turn';
  const usage = { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 };
  return [
    ['message_start', { message: { id: `msg_${id}`, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage } }],
    ...blocks.flatMap((b, index): [string, object][] => [
      ['content_block_start', { index, content_block: 'say' in b ? { type: 'text', text: '' } : { type: 'tool_use', id: `toolu_${id}${index}`, name: b.tool, input: {} } }],
      ['content_block_delta', { index, delta: 'say' in b ? { type: 'text_delta', text: b.say } : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }],
      ['content_block_stop', { index }],
    ]),
    ['message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } }],
    ['message_stop', {}],
  ];
}

export async function scripted(reply: Reply): Promise<{ url: string, close(): void }> {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d: Buffer) => { body += d.toString(); });
    req.on('end', () => {
      let q: unknown = null;
      try { q = parseJson(body); } catch { /* answered as an empty request */ }
      if (!/^\/v1\/messages(?:\?|$)/.test(req.url ?? '') || field(q, 'stream') !== true) {
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":10}');
        return;
      }
      // a request with no tools is Claude Code's own (a title, a suggestion), not a turn
      const room = /sub-human room ([a-z]+-\d{4})/.exec(body)?.[1] ?? '';
      const blocks = list(field(q, 'tools')).length ? reply({ last: lastIn(list(field(q, 'messages'))), room, planFile: /[^\s"'`\\]+\/\.claude\/plans\/[\w-]+\.md/.exec(body)?.[0] ?? null }) : [{ say: 'ok' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const [type, data] of events(text(field(q, 'model')), blocks)) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      res.end();
    });
  });
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  const port = portOf(server);
  return { url: `http://127.0.0.1:${port}`, close: () => { server.close(); server.closeAllConnections(); } };
}
