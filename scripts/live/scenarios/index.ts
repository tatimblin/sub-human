/** The scenarios, in the order a round plays them. */
import type { Scenario } from '../scenario.ts';
import { portQuestion } from './port-question.ts';

export const SCENARIOS: readonly Scenario[] = [
  portQuestion,
  // next, each its own file here:
  //   leave-room        one person leaves; the other's Claude knows, and nothing dials back
  //   lost-connection   the link drops and comes back; what was said meanwhile arrives once
];

/** The scenarios named, or all of them; an unknown name is an error that lists the known ones. */
export function pick(names: readonly string[] | null, all: readonly Scenario[] = SCENARIOS): Scenario[] | { error: string } {
  if (names === null) return [...all];
  const unknown = names.find(n => !all.some(s => s.name === n));
  return unknown === undefined ? all.filter(s => names.includes(s.name)) : { error: `no scenario "${unknown}"; there is ${all.map(s => s.name).join(', ')}` };
}
