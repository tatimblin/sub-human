// PostToolUse on SendMessage: keeps each message that was delivered as `TO: TEXT` in .claude/sent.txt, for the test to read.
import fs from 'node:fs';

interface Sent { tool_input: { to: string, message: unknown }, tool_response: { success: boolean } }
const parse: (json: string) => Sent = JSON.parse;
const { tool_input: { to, message }, tool_response } = parse(fs.readFileSync(0, 'utf8'));
if (tool_response.success) fs.appendFileSync(`${import.meta.dirname}/sent.txt`, `${to}: ${String(message).replace(/\s+/g, ' ')}\n`);
