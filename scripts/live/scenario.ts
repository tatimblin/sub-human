/**
 * scenario: one situation two people meet in a room, written once and played by two real sessions, on one computer or
 * on two. The host opened the room and the guest is in it before either half starts; a scenario never sets that up.
 *
 * To add one: a file in scripts/live/scenarios/ that exports a Scenario, and its line in scenarios/index.ts. Nothing
 * else changes. The plugin under test is a copy taken from another place (plugin.ts), so changing the plugin never
 * changes what judges it.
 */
import type { Facts } from './transcript.ts';
import type { Reply } from './rehearsal.ts';

export type Side = 'host' | 'guest';
/** The names they go by in every run. */
export const NAMES: Readonly<Record<Side, string>> = { host: 'sam', guest: 'demo' };

/** What one side's half may do: type as its person would, look at its own session, and pass a mark to the other side. */
export interface Stage {
  /** Type a prompt or a /command as the person, and press Enter. */
  type(text: string): Promise<void>;
  /** Wait until this session's record shows it; false when it doesn't within the time a run is watched. */
  until(seen: (f: Facts) => boolean): Promise<boolean>;
  /** What this session's record shows since both sides were in the room. */
  facts(): Facts;
  /** Tell the other side's half to go on, and wait for its mark. Marks are the scenario's own names. */
  tell(mark: string): Promise<void>;
  hear(mark: string): Promise<void>;
}

/** pass, or why not in plain words; a run that never got a fair try (no sign-in, a cap, a lost computer) is void. */
export interface Verdict { pass: boolean, why: string }

export interface Scenario {
  name: string;
  title: string;
  /** What a perfect run takes on each side: more turns than this are wasted, more plugin lines are extra. */
  needs: Readonly<Record<Side, { turns: number, lines: number }>>;
  play: Readonly<Record<Side, (s: Stage) => Promise<void>>>;
  judge(host: Facts, guest: Facts): Verdict;
  /** Scripted Claudes for --rehearse, by kind (`good` does all it should; another shows one way it goes wrong). No model runs. */
  rehearse: Readonly<Record<string, Readonly<Record<Side, Reply>>>>;
}
