// The hooks module hooks.json names: it wires each part's hooks and does nothing else. Every `$` call sits in the file
// that registers its hook (a `$` passed across a function or file doesn't load); the parts share plain data only.
import type { On, PluginOptions } from 'claude-code';
import { registerAtRoom } from './at-room.js';
import { registerCapture } from './capture.js';
import { registerCommand } from './command.js';
import { registerContext } from './context.js';
import { registerFollow } from './follow.js';
import { registerMessages } from './messages.js';
import { registerStatus } from './status.js';
import { registerTools } from './tools.js';
import { registerTasks } from './tasks.js';
import { registerAdmit } from './admit.js';
import { registerBand } from './band.js';
import { registerWake } from './wake.js';
import { registerPlans } from './plans.js';

export function register(on: On, options: PluginOptions): void {
  // the Invite through setting (plugin.json userConfig, in /config): plain data for the parts that invite
  const invite = typeof options.invite === 'string' ? options.invite : undefined;
  registerAtRoom(on); // outermost: an @room line goes to the room before any other part sees the prompt
  registerFollow(on);
  registerCapture(on);
  registerContext(on);
  registerStatus(on);
  registerTools(on);
  registerTasks(on);
  registerAdmit(on);
  registerBand(on, invite);
  registerMessages(on);
  registerWake(on);
  registerPlans(on);
  registerCommand(on, invite); // innermost: news (status.ts) and invite (admit.ts) see /room first
}
