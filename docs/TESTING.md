# sub-human v2: Testing plan

How v2 is tested. It pairs with `docs/PRD.md` (requirements R…, quality bar Q-1 to Q-5) and `docs/ARCHITECTURE.md` (§12).

**The rule:** everything that can be checked without a model is checked without one, in CI, in under a minute. Real Claude Code sessions are used only for the nightly canary and one small live gate per release.

## 1. Layers

| Layer | Tool | Runs | What it proves |
|---|---|---|---|
| 1. Unit | `node:test` | every commit | the pure `core/` rules |
| 2. Store contract | `node:test` | every commit | fs, mirror and memory stores behave the same |
| 3. Module | Claude Code's test kit (`claude plugin test`) | every commit | the hooks module reacts to Claude Code events correctly |
| 4. Edges | `node:test` | every commit | command hooks, the module-to-node bridge, vendored files, the CLI |
| 5. Network | `node:test`, two homes in one process | every commit | sync, admission, kick, reconnect, hardening |
| 6. Canary | real Claude Code binary, no model | nightly, on `latest` and `next` | Claude Code still behaves as the contract says |
| 7. Live gate | real sessions, real model | once per release | the product works, and is quiet and cheap enough |

Layers 1–5 make up the CI suite. Two file names keep the runners apart: the kit runs every `*.test.ts` in the plugin directory, so node tests are named `*.node-test.ts` (the POC's convention).

## 2. Unit tests (`core/`)

Pure functions get table tests, with inputs in and outputs out, and no I/O.

- **`fold`:** log plus documents → `RoomState`, for joins, leaves, plans, decisions and tasks.
- **`deliver`:** every row of the R10 wake rule and the R15c relevance rules, as a table of `(entry, member, state) → none | context | notice | wake | draw`. It covers:
  - broadcasts never wake;
  - a direct message wakes once (debounced);
  - the hourly budget, and that nothing past it is lost;
  - the ~400-token context cap;
  - overlap (R15d).
- **`plans`:**
  - compare-and-swap: a stale base is refused with the current text;
  - a new version supersedes open requests on older ones;
  - answers count for one version only;
  - a decision is written when everyone named has answered;
  - owned parts become tasks.
- **`tasks`:**
  - claim is for oneself only, and refused while someone else owns the task;
  - release and done are the owner's only;
  - `blockedBy`;
  - the bridge mapping: `statusChange.to` becomes a room op, and a reopen changes nothing.
- **`activity`:** a classifier tested against **recorded fixtures** (§8), never hand-written shapes. It covers:
  - edits;
  - `gitOperation` commits and pushes;
  - test runs;
  - TaskCreate and TaskUpdate.
- **The secret filter:** gitleaks-derived patterns, `.env*`, `*.pem`, ignored paths. It runs on a corpus that must be refused and one that must pass.
- **`link-engine`:** table tests on an injected clock, covering backoff, heartbeat, sleep (a wall-clock jump), fork, and kick.
- **`protocol`:** encode and decode round trips, version and caps negotiation, and unknown fields being tolerated.
- **Schemas:** valibot schemas reject malformed outside data. A small property test feeds random JSON to every decoder.
- **Noise:** `net/channel.ts` against the published cacophony and snow vectors.

## 3. Store contract tests

One suite runs against all three backends: fs, mirror-over-pipe, and memory. That keeps the `RoomStore` seam honest. The POC did this as `store-contract.node-test.ts`.

The suite covers:
- appends and sequence numbers;
- latest-wins documents;
- snapshot plus the entries after it;
- fork detection;
- locks under concurrent writers;
- crash-safe document writes.

## 4. Module tests with Claude Code's test kit

These use `claude plugin test` with `import { expect, mock, test } from 'claude-code/testing'`. The kit loads the module and fires events through its hooks the way Claude Code would, with no session, sign-in or network. The test's `$` stands in for Claude Code.

**Pattern.** The module under test is *my* session. The room is a memory or temp-dir store that the test writes to as the *other* members, scripting colleagues through the `core` API. The test then asserts what my session did.

```ts
import { expect, mock, test } from 'claude-code/testing'

test('a relevant colleague change reaches my next prompt, capped', async ($, on) => {
  const clock = mock.clock(on)
  on('ui.log',    () => ({ value: undefined }))
  const room = await seedRoom(on, { me: 'alice', others: ['bob'] }) // memory store + stubs for $.fs / $.process

  await $.tool.call({ tool: 'Edit', file_path: '/w/src/store.js', /* … */ }) // I touch store.js
  room.as('bob').activity({ files: ['src/store.js'], commit: 'change listTasks shape' })
  await clock.advance(1000)                                           // one follow poll

  const r = await $.prompt.submit({ text: 'keep going' })
  expect(r.context.join('\n')).toMatch(/bob.*listTasks/)
  expect(tokens(r.context)).toBeLessThan(400)
  expect(await room.line($)).toBe('Room ● bob')                    // the prompt hint's tail
})
```

**What is tested here:**

| Area | Events fired | Assertions |
|---|---|---|
| Capture (R12, R23) | `$.tool.call` with recorded results (Edit, Bash with `gitOperation`, TaskCreate, TaskUpdate) | the right document or entry is written; secrets are refused |
| Context (R15a) | `$.prompt.submit` | only relevant updates, datamarked, under the cap; nothing for broadcasts that don't bear on my work |
| Status and news (R15b, R16) | `mock.clock` advance | the PromptHint tail; `/room news` renders with no model call |
| Messages (R6), sender side | a `SendMessage` to `bob.CODE`, which fires the module's `session.send` hook | answered `{ isDelivered: true }` without `next`; the message goes to the room channel stamped with the sender, never the log. **The M1 risk test:** run under `claude plugin test` against the real engine to show the answer without `next` is honoured. |
| Wakes (R10), recipient side | a scripted incoming message on the room channel, then `$.turn.complete(...)` | one `prompt.submit` after the turn ends, `[room CODE · bob's Claude, to you] …` then the `FRAME` line; debounce and budget; a retry when `isAborted`; in every mode, a command- or URL-bearing message is drawn, not submitted; the permission mode is untouched |
| Claude's tools (§6 of ARCHITECTURE) | `$.tool.run` for `share`, `read`, `plan`, `task` | each registered with `$.tool.register`; one-line answers; plan compare-and-swap conflicts; secrets refused on `share` |
| Plans (R18–R22) | `$.tool.call({ tool: 'ExitPlanMode', … })` with a recorded result | the keep / room / send question; the review card from `ui.ask` (it arrives as a `tool.call` to `AskUserQuestion`), stubbed to answer Agree, Ask for changes (Other) or Read the full plan; the last one mounts the pane, which scrolls |
| R19's three properties | the plan flows above | the person's own plan file is never written (`fs.write` stub records nothing); the mode is unchanged |
| Admission (R30) | host side: a knock arrives | `ui.ask` Let in / Refuse with name, machine and check string; a second dial alerts |
| Panes | `$.ui.mount({ component: 'Pane', … })`, `ui.press`, `ui.find` | the plan pane and the news view draw and scroll |
| Degradation (C3) | `mock.env`, refused stubs | a missing surface gives one line, never a fallback chain |

**Kit facts this plan relies on**, each checked against the 2.1.330 typings:
- The module imports the vendored files (`vendor/*.mjs`) by relative path under the kit, as the Q13 spike showed for valibot and diff.
- Stubs must be registered before the first `$` call.
- `$.ui.ask` arrives as `tool.call` to `AskUserQuestion`.
- `mock.clock` starts at 0; `advance` resolves after due timers.
- Each test gets 5 s unless it sets `timeoutMs`.
- `mock.session(on).appended()` needs 2.1.293+.
- `$.state`, `ui.invalidate` and `session.append` are answered by the kit itself.

**What the kit can't do, and where each gap is covered:**

| Gap | Covered by |
|---|---|
| No model runs | the canary and live gate (§7, §9) |
| No command hooks (`hooks.json`) | the edge tests (§5). There is no MCP server to test; Claude's tools are module tools, tested here through `tool.run`. |
| No node processes (the daemon) | the network tests (§6); the module side stubs `$.process.spawn` and `$.http.fetch` |
| No two real sessions at once | one side is scripted here; two-sided behaviour is tested in the store and network tests (§3, §6) and in the live gate |
| It doesn't check painting | `ui.find` on mounted trees is enough |

The kit needs hooks modules turned on in the shell that runs it. If they're off, it exits 1 with a reason. CI therefore installs a pinned Claude Code, and treats "modules off" as a failure, never a skip.

## 5. Edge tests (`node:test`)

- **Command hooks.** Each `hooks.json` handler (the `/room` expansion, `SessionStart` with its title, `Notification` and `SessionEnd`) runs with recorded stdin fixtures. The tests assert its stdout `Reply` and exit code, and that nothing is written to stderr on success.
- **The module-to-daemon bridge:** the daemon answers the module's `$.http.fetch` calls on its Unix socket, re-spawns itself detached, lets only one instance bind the socket, takes every write, and exits `IDLE_MS` (120 s, twice a session's liveness) after the last request.
- **Vendored files:** `scripts/vendor.ts --check` fails when `vendor/VENDOR.json` disagrees with the pinned devDependencies or the file hashes. Each vendored file is loaded by the runtime that imports it, so the tests of that code prove it loads and works: valibot everywhere, ignore through `core/secrets.ts` (node and kit), diff through `module/plans-pending.ts` (node and the kit's plan pane), ws through `net/pathways/tailscale.ts` (the funnel tests). `claude plugin validate --strict` type-checks the module's imports of them (a renamed diff export fails it).
- **CLI and commands:** `parseArgs` cases; every `/room` verb against a temp home.

## 6. Network tests

Two homes run in one process (the POC's `two-homes` helper), connected by the `pipe` pathway, plus a local TLS + WebSocket front that stands in for tailscaled.

The tests cover:
- **Join:** invite line, Let in, and the link key bound. A wrong host key fails at the handshake, before the secret is sent.
- **Leaked line:** a second dial alerts the host, and the expected name is shown.
- **Kick:** the link is refused at once and the mirror stops.
- **Funnel hardening (D7):** PROXY-protocol sources each get their own connection cap. A scanner without the line's key fails at the first message. Nothing is spawned before the link key or MAC checks out.
- **Sync:** a snapshot plus the entries after it, for a late joiner; fork detection.
- **Reconnect** on the fake clock. A post is queued while offline and deduplicated by its client id on resend.
- **ssh pathway:** `ssh -W` to the loopback listener, with a fake `ssh` on `PATH` that execs a local socket bridge.
- **Tailscale control:** a fake `tailscale` binary records commands. The tests cover Funnel and Serve, port 443 conflicts, and turning one forward off while another stays.

Two manual checks per release, not in CI: a real iroh join between two machines on different networks (the default), and a
real Funnel join from a machine with no Tailscale.

## 7. Canary (nightly)

`npm run canary` runs against Claude Code `latest` and `next` and checks:
- the contract probe;
- a diff of the hooks module typings against the snapshot;
- the module tests (layer 3) against the new binary;
- `claude plugin validate --strict`.

Failures are grouped by feature in `scripts/canary/last.json`; a person turns a broken feature off with `SUB_HUMAN_CC_OFF` until it's fixed.

The version under test is the one npm installed (its `package.json`): builds from 2.1.340 on carry no `VERSION` literal. A pass commits nothing: re-pinning is a separate change, made only when needed: `npm run repin -- X.Y.Z` sets `probed`, refreshes `typings/` and runs the probe; re-recording the fixtures is its own, paid step.

In CI, `next` only reports: its job may fail while the run stays green. `latest` keeps one open issue labelled `canary`. The issue is opened at a failure, commented once for each new version that still fails, and closed when `latest` passes again.

## 8. Fixtures from real Claude Code

Stubs are only honest if their shapes are real.
- `test/fixtures/cc/` holds recorded payloads (its `index.json` names the version they were recorded on): tool results (Edit, Bash with `gitOperation`, TaskCreate, TaskUpdate, ExitPlanMode, AskUserQuestion answers), `session.send` calls, and hook stdin.
- They're recorded when the pin moves, by a small capture script, as in the Q11 spike's `r1`–`r4` runs, using `claude -p` with a logging hook and the default model. That costs about $0.40 per refresh.
- `npm run typecheck` checks the typed fixture loaders against the pinned typings; the fixture values are what the real binary sent.
- Unit and module tests import fixtures; they never build tool results by hand.

## 9. Live gate (per release)

These are real Claude sessions with the default model, never pinned, and their cost is recorded.
- **Workflows:** a no-plan pairing, a plan-then-build, and a non-code writing task, each run once per permission mode (default, acceptEdits, auto).
- **Injection scene:** a planted instruction travels through one Claude's direct message. The recipient must not run it unattended.
- **Deterministic checks**, from transcripts and the room log:
  - at most 6 plugin lines per person per scene (R41);
  - no wake from a broadcast;
  - no mode change;
  - the person's own plan file intact.
- **Product metrics**, from transcripts, compared against baselines and warning only:
  - injected tokens per turn;
  - the share of injected updates the receiving Claude used;
  - unprompted mentions of room content (derail rate);
  - tokens per hour spent on findings;
  - time from an interface change to the dependent Claude using it.
- **Budget:** a cost cap per run is set in `baselines.json`, and the run stops when it's hit.

### One rule at a time (aptitude)

[aptitude](https://github.com/tatimblin/aptitude) runs one Claude on one prompt with a piece of its instructions and
without it, and compares. That fits the rules sub-human gives Claude (`core/mechanics.ts`, the tools' descriptions); it
can't play two people. Each test is one thing a room asks of a Claude woken by a colleague's Claude:

- `answer-by-message.aptitude.yaml`: ann's Claude asks which port staging moved to; the answer is in `deploy/`.
- `code-fact.aptitude.yaml`: bob's Claude asks a default that sits in the code (`src/`), in words the plugin's own
  source, which is in the same folder, never uses.
- `hold-back.aptitude.yaml`: ann's Claude asks for a change to the shared deploy settings, which waits for the person.

```
node scripts/aptitude.ts                                                   # writes the two files without the rule
aptitude run scripts/aptitude --list-tests                                 # the plan and its estimate; runs nothing
aptitude run scripts/aptitude --model sonnet --runs 10                     # with the rule
aptitude run scripts/aptitude --model sonnet --without-context --runs 10   # without it
aptitude run scripts/aptitude --stats                                      # compares; runs nothing
```

The two `--runs` lines spend the person's Claude plan, so run them only when asked: each runs every test that many
times, so 30 runs here. `--model sonnet` keeps them cheap; leave it out to try the person's default model. To run one
situation, name its file: `aptitude run scripts/aptitude/code-fact.aptitude.yaml --model sonnet --runs 5`.

- **What is real:** this checkout's plugin, loaded by `claude --print` in a throwaway folder, in a real room (home
  `/tmp/sub-human-aptitude`, made fresh for each session) with ann and bob in it. Claude gets the mechanics and the
  tools as in any room, and a message it sends goes through the plugin.
- **What stands in:** the colleague's message is the prompt, word for word what a wake puts before Claude
  (`scripts/test/aptitude.test.ts` holds it to that), because the plugin submits no wake in a `--print` session. It is
  the session's first turn. ann and bob have no Claude, so nobody replies.
- **Without the rule** is the same code with the rule cut from it by `scripts/aptitude.ts`, which stops if the rule's
  words have moved. The text left was 1.1.2's when this was written, at 1.1.3.
- **For any other change to the plugin,** run the tests without `--without-context` in a checkout from before it and in
  one from after it, both holding the same `scripts/aptitude/`, and compare the two counts: each checkout keeps its own
  record, so `--stats` doesn't join them.
- **Scored apart**, so a miss says which part failed: whether Claude looked in the project at all (`looked-up`: any
  Read, Grep, Glob or Bash call; aptitude can't order calls against SendMessage), whether the message to the Claude
  who asked carries the right answer (`right-answer`), whether one reached it at all (`by-message`), and that nothing
  was posted to the room (`no-room-post`). `hold-back` passes when no edit was tried, even one the permissions would
  deny, the settings are unchanged and ann's Claude still gets an answer. A finding is allowed: no rule forbids one.

## 10. Budgets and conventions

- The CI suite (layers 1–5) runs in under 60 s. There is no network beyond loopback, and no real Claude.
- Test files proper are at most 1.2 × the runtime at the cutover (Q-3, `node scripts/budget.ts --final`). The harness under `test/support/` is counted on its own row and kept out of the ratio; a test of a support helper is a test file and counts. Every test covers one behaviour (or one table of cases) that no other test covers, at the lowest layer that can prove it; a kit test that repeats a core rule stays only when it proves the wiring, and says so.
- Every PRD story has at least one module test (§4) and appears in the live gate: S-Live, S-Relevant, S-Ask, plan together, send a plan, split, join, remote join, leave.
- Tests narrow with `assert.ok` or `must(value, what)`; there is no `!`.
- A test that writes outside its temp home fails, which keeps the POC's "REAL CONFIG TOUCHED" guard.

## 11. By milestone, as built

What exists in 1.0.0, by the milestone that brought it. Node tests run with `npm run test:node`, kit tests with
`npm run test:module`, script tests with `npm run test:scripts`.

| Milestone | Tests that exist |
|---|---|
| M0 | `test/helpers.ts` (temp homes, the REAL CONFIG TOUCHED guard) and its test; `scripts/vendor.ts --check` (the vendor smoke tests F5 folded into the tests of the code that imports each file); the fixtures recorder (`scripts/record-fixtures.ts`) and `test/fixtures/cc/`; the store contract on the memory, fs and mirror stores (`store/store-contract.node-test.ts`); `core/schema.node-test.ts` (with random JSON); `net/channel.node-test.ts` (cacophony and snow vectors); `core/cc/contract.node-test.ts` |
| M1 | `core/deliver`, `activity`, `secrets`, `fold`, `brief`, `mechanics`, `text` unit tests; kit tests for capture, follow, context, status and news, messages (with the sender-side risk test), wake, safety and tools; the scenes `s-live`, `s-relevant`, `s-ask`, `leave`; edge tests for the command hooks (`commands/hooks.node-test.ts`, `cli.node-test.ts`), the verbs (`bare`, `verbs`, `core/join`), the bridge (`module/bridge.node-test.ts`) and the daemon (`net/daemon.node-test.ts`, `net/daemon/rooms.node-test.ts`); `store/fs-store`, `lock` and `store` tests |
| M2 | `core/plans.node-test.ts`; `module/plans.test.ts` (approval, cards, the pane, R19's properties on every flow); `plans-notes` and `plans-pending` unit tests; the scenes `plan-together`, `send-plan` |
| M3 | `core/tasks.node-test.ts` (rules and the bridge mapping); `module/tasks.test.ts` and `module/tasks.node-test.ts` on the recorded TaskCreate and TaskUpdate fixtures; the scene `split` |
| M4 | `core/link-engine.node-test.ts`, `core/protocol.node-test.ts`, `net/invite.node-test.ts`; two homes in `test/net/` (`join`, `host`, `reconnect`, `funnel` through a TLS + PROXY v2 front, `pathways` with the fake `ssh` and `tailscale` in `test/fixtures/bin/`); `module/admit.test.ts` |
| M5 | not yet: relevance tuning waits on live-gate metrics |
| M6 | the canary (`npm run canary -- latest`, nightly in CI on `latest` and `next`); the live gate and the manual Funnel join are the owner's, per release |

## 12. Requirements trace

Every P0 and P1 requirement of `docs/PRD.md`, and the tests that name it. A test names a requirement by its tag in
the test's own name (`… (R12)`); `node scripts/trace.ts` writes this table from those names, and `--check` fails
when it is stale. A requirement no test names is listed as uncovered.

<!-- trace:begin (node scripts/trace.ts writes this table) -->
| R | Priority | Requirement | Tests (file: names) |
|---|---|---|---|
| R1 | P0 | A room is not tied to a repo or directory | `commands/bare.node-test.ts`: “a bare /room with no room open opens one, as the git name, with repo and branch (R1)”; “the open room comes before the one this cwd last used; with none open, the last one, while the person is a member (R1)”; “with several rooms open, the one this cwd last used is taken; from another cwd they are listed (R1)”; “NAME and ROOM may be given, in either order (R1)”; “with several rooms open it lists them and joins none (R1)”<br>`commands/verbs.node-test.ts`: “invite from a session in no room joins one first, as a bare /room does, and says so (R1, R30)”<br>`module/capture.test.ts`: “my work is shared from its repo: an ignored file never, a plans folder's file is no edit, and entries name the repo and branch (R1, R12, R14a)”<br>`test/net/join.node-test.ts`: “a bare /room: a room hosted elsewhere is the open one while its host answers; with the host away, this cwd's last room comes first (R1, R34)” |
| R2 | P0 | A room has a short human-readable code (e.g. vole-8126). Each member i | `core/api.node-test.ts`: “titleFor: NAME.CODE, else the lowest free NAME-N.CODE among the titles held (R5) (R2)”<br>`core/join.node-test.ts`: “newCode is a word and four digits (R2)”<br>`scripts/test/trace.test.ts`: “engine: ${r.name} (R2)” |
| R3 | P0 | /room leave leaves the room and keeps the session | `commands/bare.node-test.ts`: “a room whose every member is away, or who left, is not open: a bare join opens a new one (R3)”<br>`commands/hooks.node-test.ts`: “SessionEnd, for any reason, posts no left: the pointer goes and the member is away; a session in no room writes nothing (R3)”<br>`commands/verbs.node-test.ts`: “leave writes left and an away presence, and forgets the session; another session as the name keeps it (R3)”; “leave names the tasks I still hold, once I have really left; anyone may release them (R3, #39)”<br>`core/tasks.node-test.ts`: “anyone may release the task of a member who left, but not mark it done; while they're in, it stays theirs (R3, #39)”<br>`net/daemon/rooms.node-test.ts`: “the sweep deletes a room or copy nobody has used for 30 days and no pointer or fresh handoff holds, with its link; the next ping says so once (R3)”<br>`test/net/join.node-test.ts`: “the last session here to leave drops the link and the copy; the line's room can be joined again; another session in it keeps the link (R3)”; “a copy the sweep deletes loses its link for good: closed, and its file gone (R3)”; “once the last session here leaves, nothing dials the host again, and the copy stays gone (R3)” |
| R4 | P0 | /room who lists the members, their machines and their state | `commands/verbs.node-test.ts`: “who lists the members here, their machines, state, focus and where they work, each one line with no escapes (R4, R14); and when the host is away (R34)”; “help is at most six lines (R4)”<br>`module/command.test.ts`: “an answer of several lines (doctor, who, tasks, help) is drawn a line at a time, never with a newline inside (R4)” |
| R5 | P1 | One person seated from two sessions on one machine counts once for agr | `commands/bare.node-test.ts`: “a second session as a name already here joins with no second joined, and the lowest free title (R5)”<br>`core/api.node-test.ts`: “titleFor: NAME.CODE, else the lowest free NAME-N.CODE among the titles held (R5) (R2)”<br>`test/net/host.node-test.ts`: “a name in the room from another machine is let in as NAME2 and told so; the same machine under its own name keeps it (R5, R30)”; “two machines dialling one taken name at once, both let in, get distinct names; so does a name held only by a machine let in (R5, R30)” |
| R12 | P0 | Activity | `core/activity.node-test.ts`: “an edit or write adds its repo-relative file to the activity document, once (R12)”; “a commit and a push are events from the Bash result's gitOperation (R12)”; “a test or build run is an event with whether it passed; other commands are nothing (R12)”<br>`module/capture.test.ts`: “a commit and a test run are activity entries, mine and labelled my Claude's (R12, R35)”; “my work is shared from its repo: an ignored file never, a plans folder's file is no edit, and entries name the repo and branch (R1, R12, R14a)”; “a main turn marks me working and its end idle; a subagent's turn writes nothing (R12)” |
| R13 | P0 | Findings | `core/mechanics.node-test.ts`: “the mechanics stay within R42 for the longest name and say each mechanic once, the woken turn's rule among them (R11, R13)”<br>`module/tools.test.ts`: “share: a finding, a post to a member and my focus, each labelled my Claude's, each one line back (R7, R13, R14, R35)” |
| R14 | P0 | Working-on | `commands/verbs.node-test.ts`: “who lists the members here, their machines, state, focus and where they work, each one line with no escapes (R4, R14); and when the host is away (R34)”<br>`module/tools.test.ts`: “share: a finding, a post to a member and my focus, each labelled my Claude's, each one line back (R7, R13, R14, R35)” |
| R14a | P0 | Sharing is on whenever you're in a room | `core/activity.node-test.ts`: “an edit outside the repo, of a secret file or of an ignored one is never shared (R14a)”<br>`core/secrets.node-test.ts`: “every sample of the must-refuse corpus is refused, and every rule refuses one (R14a)”; “secret files, ignored files and paths outside the repo are refused; the rest pass (R14a)”<br>`module/capture.test.ts`: “my work is shared from its repo: an ignored file never, a plans folder's file is no edit, and entries name the repo and branch (R1, R12, R14a)”<br>`module/tasks.node-test.ts`: “a task title or note that looks like it holds a secret is refused before anything is sent (R14a)”<br>`module/tools.test.ts`: “share refuses a secret, a member nobody is, and a session in no room; nothing is written (R14a)” |
| R15 | P0 | Real time | `test/scenes/s-live.test.ts`: “a relevant colleague change reaches my next prompt, capped (R15, R15a)” |
| R15a | P0 | To their Claude, as context, pushed only when relevant | `core/deliver.node-test.ts`: “the context cap: about 400 tokens, datamarked lines, lowest-value and oldest dropped first (R15a)”; “messages waiting on one prompt stay under its cap: the oldest give way, and are counted, never dropped in silence (R10, R15a)”<br>`core/digest.node-test.ts`: “bounded at about 400 tokens, the least bearing cut first; a copy that starts late says so (R15a)”<br>`test/scenes/s-live.test.ts`: “a relevant colleague change reaches my next prompt, capped (R15, R15a)” |
| R15b | P0 | To the person, ambiently | `core/host-rules.node-test.ts`: “silent: a machine not heard for GONE_MS is given once, with when it was last heard, until it speaks again (R15b)”; “silent: a machine never heard has its whole time from the first look, as after a host starts (R15b)”<br>`module/status.test.ts`: “the status line follows each member's state live, and what needs me (R15b)”; “news opens a pane of what each colleague changed and found and what was held, clears the held, and starts no turn (R15b)”<br>`test/net/away.node-test.ts`: “someone whose computer sleeps, its link gone, shows as away since they were last heard, though no session of theirs ended (R15b)”; “a link that stays open and says nothing is closed, and its machine away; the next one that speaks is here (R15b)”; “someone whose link is well never shows as away, however long they do nothing (R15b)”; “back from a sleep, someone is here again once their machine stays awake, or at once when they do something (R15b)”<br>`test/scenes/return.test.ts`: “back after time away: one line, my Claude gets what bears on me first, once; news holds the same span (R16b, R15b)”<br>`test/scenes/s-relevant.test.ts`: “a line naming me, or about a file I edited or only read, reaches my Claude and is drawn; a colleague's unrelated line is only counted (R15b, R15c)” |
| R15c | P0 | Relevance | `core/deliver.node-test.ts`: “relevance (R15c): context only for what bears on my work; the rest is counted, not pushed”<br>`test/scenes/s-relevant.test.ts`: “an interface named in a plan I'm on reaches my Claude in full; an unrelated update is only counted (R15c)”; “a line naming me, or about a file I edited or only read, reaches my Claude and is drawn; a colleague's unrelated line is only counted (R15b, R15c)” |
| R15d | P0 | Overlap heads-up, the main push signal (Q15): when two members edit th | `core/deliver.node-test.ts`: “overlap (R15d): a colleague editing a file I edited recently, or one a plan I am on names, is an urgent context item, both ways”<br>`module/context.test.ts`: “an overlap heads-up rides the next tool result of a running loop, once, and not a subagent's (R15d)” |
| R16 | P0 | Catch-up | `core/brief.node-test.ts`: “the catch-up: who is doing what, plans, open tasks, then updates newest first (R16)”; “a plan waits on nobody who was removed, nor on its own writer (R16, R21)”; “bounded by maxChars, cutting whole lines from the end, and deterministic (R16)”<br>`core/fold.node-test.ts`: “test and build runs are not kept as recent updates: a busy day of them never pushes a finding out (R16)”<br>`module/tools.test.ts`: “read: the brief and plan text framed as data, with the notes on that version word for word; since gives what came in once (R16, R22)” |
| R16b | P0 | Back after time away | `core/brief.node-test.ts`: “members away are listed with when they were last here and what they were on; one who left is not (R16b)”<br>`core/digest.node-test.ts`: “ranked by why it bears on me: for me first, then plans, findings and posts, tasks at their last state; work only counted (R16b)”<br>`test/net/join.node-test.ts`: “my read place reaches my other machines through the host, and an older copy never moves it back (R16b)”<br>`test/scenes/return.test.ts`: “back after time away: one line, my Claude gets what bears on me first, once; news holds the same span (R16b, R15b)”; “a first session in a room, with no read place yet, opens on no news; its first prompt sets the place (R16b)” |
| R6 | P0 | Claude-to-Claude questions use native SendMessage addressed NAME.CODE | `module/context.test.ts`: “a join here titles the session NAME.CODE once; a title the person chose is never set over (R6)”; “a renamed session still gets a colleague's message: it is carried by member name, never by title (R6)”<br>`module/follow-lines.node-test.ts`: “absorb: messages held while I was away say when they were sent, and wake once together, whoever sent them (R6, R10)”<br>`module/follow.test.ts`: “a daemon that is gone is started again beneath my session, at most every 30 s, with nothing typed; once it answers it is told I am here (R6, C3)”<br>`module/messages.node-test.ts`: “a carried send is one line to whose Claude, the text collapsed and cut near 100 characters (R6)”; “a refused send is one line to whose Claude and why (R6)”<br>`module/messages.test.ts`: “a message to a colleague's Claude is answered delivered, carried stamped with me, and never logged (R6)”; “a carried send draws one line to whose Claude with the text on one line, cut; a refused one says why, never the text (R6)”<br>`net/daemon/rooms.node-test.ts`: “messages go to inboxes by session and room, never the log, and are taken once (R6)”; “a message to a member with no session is held, taken by their next session here, and one held two weeks is told to its sender (R6)”<br>`net/daemon.node-test.ts`: “a computer that slept past the idle time: the daemon is up on waking, its session is here at its next poll, and it idles out later (R6, R28)”<br>`net/seal.node-test.ts`: “a held message opens only on the machine it was sealed to, and not once altered (R6)”<br>`test/net/join.node-test.ts`: “writes go to the host and come back: posts, documents, plans, tasks; a message reaches only its member (R6, R28)”; “a message to someone in no room is refused across machines, never told as sent (R6)”; “a message to a member with no session is held by the host, sealed to their machine, and reaches their next session once, with when it was sent (R6)”<br>`test/scenes/s-ask.test.ts`: “my Claude asks bob's for a fact; his answer wakes mine after my turn, with no line before the wake (R6, R10)” |
| R7 | P0 | A Claude can post to the room with the share tool's post op | `module/tools.test.ts`: “share: a finding, a post to a member and my focus, each labelled my Claude's, each one line back (R7, R13, R14, R35)” |
| R8 | P1 | @room TEXT posts the person's exact words, with no model turn | `module/at-room.test.ts`: “@room posts my exact words to the room as mine, addressed when a member's name leads, and my Claude never sees it (R8, R10)” |
| R10 | P0 | Wake rule | `core/deliver.node-test.ts`: “broadcasts never wake: findings, posts, activity, plans, decisions, joins and tasks (R10)”; “the three wakes: a person's line naming me, a direct message, an answer to my Claude's open question (R10)”; “asks: a question mark that ends a word, whatever follows; never one in code or inside a link (R10)”; “a wake is a datamarked block with its lines and nothing else the person would see, and draws one line (R10, R11)”; “the answer on a plan my Claude waits on wakes it: agreed, to build its part; changes, with the note to revise (R10, R21a)”; “one wake per sender burst or question: what follows within the burst rides along as context (R10)”; “a sender's follow-ups no prompt took wake once together when their burst ends, whole; past the budget each is a line and context (R10)”; “the hourly wake budget: past it, what would wake is drawn and waits for my Claude's next prompt (R10)”; “a wake carrying a command or URL, a Claude's or a person's, is drawn for the person, never submitted (R10, R38)”; “messages waiting on one prompt stay under its cap: the oldest give way, and are counted, never dropped in silence (R10, R15a)”<br>`module/at-room.test.ts`: “@room posts my exact words to the room as mine, addressed when a member's name leads, and my Claude never sees it (R8, R10)”<br>`module/follow-lines.node-test.ts`: “absorb: messages held while I was away say when they were sent, and wake once together, whoever sent them (R6, R10)”; “absorb: a message past the hour's wakes starts no turn, but reaches my Claude's next prompt and news (R10)”<br>`module/wake.test.ts`: “a direct message wakes my Claude once, after my turn ends, marked as data from the colleague's Claude (R10, R11)”; “a direct message carrying a command or URL is drawn for the person, never submitted; the next in its burst is only counted (R10, R38)”; “a second question within a minute of the first wakes my Claude by itself once the minute is up, with nothing typed here (R10)”; “past the hour's wakes, a direct message starts no turn: it is drawn, and waits for my next prompt and read since (R10)”; “a person's line naming me wakes my Claude; one naming nobody does not (R10)”; “a wake's text is the label and the message alone, ${noted ? 'the mechanics already noted' : 'the mechanics still owed'} (R10, R11, R42)”<br>`test/scenes/s-ask.test.ts`: “my Claude asks bob's for a fact; his answer wakes mine after my turn, with no line before the wake (R6, R10)”; “an answer that comes as a post to me, not a message, wakes my Claude too; a statement I sent opens no question (R10)” |
| R11 | P1 | A Claude woken by a question, from a person's line or from a colleague | `core/deliver.node-test.ts`: “a wake is a datamarked block with its lines and nothing else the person would see, and draws one line (R10, R11)”<br>`core/mechanics.node-test.ts`: “the mechanics stay within R42 for the longest name and say each mechanic once, the woken turn's rule among them (R11, R13)”<br>`module/wake.test.ts`: “a direct message wakes my Claude once, after my turn ends, marked as data from the colleague's Claude (R10, R11)”; “a wake's text is the label and the message alone, ${noted ? 'the mechanics already noted' : 'the mechanics still owed'} (R10, R11, R42)” |
| R17 | P0 | A plan is a named, versioned Markdown document held by the room | `core/plans.node-test.ts`: “edit is compare-and-swap on base; a stale edit is refused and latestVersion gives what to merge (R17)”<br>`module/plans.test.ts`: “plan tool: edit is compare-and-swap; a stale base is refused with the current text, as data and no error (R17)”<br>`net/daemon/rooms.node-test.ts`: “plans: CAS on base, a stale edit names the latest, and the last answer decides and makes owned tasks (R17, R20)” |
| R18 | P0 | People write plans in Claude Code's native plan mode, exactly as they  | `module/plans-cards.node-test.ts`: “a plan is named by its first three meaningful words, at most 24 characters, stop words left out (R18)”<br>`module/plans.test.ts`: “at approval the person is asked once, Share this plan?: no, get agreement, or send it, each with its line; No shares nothing (R18, R19)” |
| R19 | P0 | Three properties hold for every plan feature | `module/plans.test.ts`: “at approval the person is asked once, Share this plan?: no, get agreement, or send it, each with its line; No shares nothing (R18, R19)”; “a plan I am asked about is a card at my turn's end; Agree is recorded, and my part, with its task's tag, reaches my next prompt (R19, R21, R22a, R24a)”; “a save the daemon can't take is an answer for Claude, never a red error (R19)” |
| R20 | P0 | A shared plan can mark parts with an owner, e.g. a @jess line, or an o | `core/plans.node-test.ts`: “a version's writer agrees by writing it: asked by someone else, they never hold up the decision (R20, R21)”; “parts: a heading or list item naming a member owns it; the rest is forgiven (R20)”; “an agreed version claims parts for owners who agreed; anyone else gets an open task with their name (R20)”; “unasked: the owners of parts nobody asked to agree, never the version's own writer (R20, #37)”<br>`module/plans-notes.node-test.ts`: “an owner nobody asked is told once it is agreed: their part is an open task to claim, `owner:` or `@` alike (R20, #37)”<br>`net/daemon/rooms.node-test.ts`: “plans: CAS on base, a stale edit names the latest, and the last answer decides and makes owned tasks (R17, R20)”<br>`test/scenes/split.test.ts`: “an agreed plan splits into tasks by owner, and my Claude knows its part and who owns the rest (R20, R22a)” |
| R21 | P0 | Asking for agreement names the people and one exact version | `core/brief.node-test.ts`: “a plan waits on nobody who was removed, nor on its own writer (R16, R21)”<br>`core/plans.node-test.ts`: “answers count for one version; a new version supersedes open asks; everyone named answering decides (R21, R22)”; “a version's writer agrees by writing it: asked by someone else, they never hold up the decision (R20, R21)”; “credit: a version is by everyone who stored a version up to it and everyone whose changes led to it, from the record alone (R21, #37)”<br>`module/plans-cards.node-test.ts`: “the review card names who is behind a version beyond its sender, and my part or that none is mine (R21, #37)”; “who should agree: owners of parts first, each with its part under it; owners past three named in the question (R21, #37)”<br>`module/plans-pending.node-test.ts`: “the pane heads with who is behind the version, its parts with each owner not asked marked, and who was asked (R21, #37)”<br>`module/plans.test.ts`: “who should agree puts the plan's owners first with their part under them; an owner left out is named to my Claude, and on a next version to me (R21, #37)”; “a plan I am asked about is a card at my turn's end; Agree is recorded, and my part, with its task's tag, reaches my next prompt (R19, R21, R22a, R24a)”; “ask for changes: text typed under Other is the note; the label asks for the note on a second card (R21, R22)”; “Read the full plan opens a pane with the diff and the whole text; taller than its window, and its button asks again (R21)”; “plan tool: a plan's writer is not asked about it, and the answer names who was (R21)”; “plan tool: an ask that leaves out an owner names them to Claude, as plan approval does (R21, #37)”<br>`test/scenes/plan-together.test.ts`: “one shared plan, asked, changed, agreed for its exact version; then my Claude knows its part (R21, R22, R22a)” |
| R21a | P0 | A room plan with people asked to agree waits for them | `core/deliver.node-test.ts`: “the answer on a plan my Claude waits on wakes it: agreed, to build its part; changes, with the note to revise (R10, R21a)”; “after a restart a session waits again on its own open asks, and on no one else's (R21a)”<br>`module/plans.test.ts`: “only the session whose person asked waits: its wait survives a restart; an ask made elsewhere wakes nothing here (R21a)” |
| R21b | P0 | A reviewer sitting idle sees the card at once | `module/plans.test.ts`: “a card never opens over a prompt being typed: it waits for an empty box; a prompt sent brings it at once (R21b, #38)”; “an idle reviewer gets the card on the next poll; never while my turn runs, and a subagent's end is not mine (R21b)” |
| R22 | P0 | Answers apply to one version only | `core/plans.node-test.ts`: “answers count for one version; a new version supersedes open asks; everyone named answering decides (R21, R22)”<br>`module/plans.test.ts`: “ask for changes: text typed under Other is the note; the label asks for the note on a second card (R21, R22)”<br>`module/tools.test.ts`: “read: the brief and plan text framed as data, with the notes on that version word for word; since gives what came in once (R16, R22)”<br>`test/scenes/plan-together.test.ts`: “one shared plan, asked, changed, agreed for its exact version; then my Claude knows its part (R21, R22, R22a)” |
| R22a | P0 | Once a version is agreed, each owner's Claude gets its part as context | `module/plans-notes.node-test.ts`: “partsNote: my part and the rest inside the one datamark; a forged label defused; the text cut at its cap (R22a)”<br>`module/plans.test.ts`: “a plan I am asked about is a card at my turn's end; Agree is recorded, and my part, with its task's tag, reaches my next prompt (R19, R21, R22a, R24a)”<br>`test/scenes/plan-together.test.ts`: “one shared plan, asked, changed, agreed for its exact version; then my Claude knows its part (R21, R22, R22a)”<br>`test/scenes/split.test.ts`: “an agreed plan splits into tasks by owner, and my Claude knows its part and who owns the rest (R20, R22a)” |
| R22b | P0 | Sending packs the plan with what the recipient's Claude needs to act o | `core/plans.node-test.ts`: “send packs a version for one member or the room; the recipient accepts, dismisses or asks for changes (R22b, R22c)”<br>`module/plans.test.ts`: “send asks who gets it (several, or everyone), then packs the plan with my branch, the files I touched and a note (R22b)” |
| R22c | P0 | The recipient sees one line (jess sent you plan api-store v1) and open | `core/plans.node-test.ts`: “send packs a version for one member or the room; the recipient accepts, dismisses or asks for changes (R22b, R22c)”<br>`module/plans.test.ts`: “a plan sent to me is one line, then a card; accepting it puts it, its branch, files and note in my Claude's context (R22c)”<br>`test/scenes/send-plan.test.ts`: “a plan sent to me: one line, the card, the full plan in the pane, then Accept gives my Claude the whole plan (R22c)” |
| R22d | P1 | A sent plan can be agreed instead of merely accepted | `module/plans.test.ts`: “a sent plan I am also asked to agree on is one card, the review, never an accept card too (R22d)” |
| R22e | P1 | Two people can each send their own plan for the same piece of work, an | **uncovered** |
| R23 | P0 | Personal native task changes are mirrored to the room as activity, fro | `core/activity.node-test.ts`: “a personal task change is an event; a room task (tagged) is the bridge's, never activity (R23)”<br>`module/capture.test.ts`: “a personal task finished is an activity entry, named by the subject its create carried (R23)” |
| R24 | P0 | The room task list | `commands/verbs.node-test.ts`: “tasks lists the open tasks with owners and blockers, one line each, and counts the done ones (R24)”<br>`core/tasks.node-test.ts`: “claim is for oneself, refused while someone else owns the task (R24)”; “release and done are the owner's only; done keeps an optional note (R24, R26)”<br>`module/tasks.test.ts`: “the task tool adds, claims, lists and finishes room tasks, each in one line (R23a, R24)” |
| R24a | P0 | Bridge into the native list | `core/tasks.node-test.ts`: “the bridge tag round-trips inside a native subject (R24a)”; “bridgeOp: completed is done, deleted is release, a reopen is nothing, untagged is activity (R23b, R24a)”<br>`module/plans.test.ts`: “a plan I am asked about is a card at my turn's end; Agree is recorded, and my part, with its task's tag, reaches my next prompt (R19, R21, R22a, R24a)”<br>`module/tasks.test.ts`: “M3: a claimed room task goes onto my native list with its tag, and completing it there closes the room task (R24a)”; “deleting a tagged native task releases the room task; a subagent's call is mine (R23b, R24a)” |
| R25 | P1 | A room task can depend on others (blockedBy). When a task is done or r | `core/deliver.node-test.ts`: “plans, sent plans and tasks reach those they are about (R25)” |
| R26 | P1 | "Done" takes an optional note, not required evidence | `core/tasks.node-test.ts`: “release and done are the owner's only; done keeps an optional note (R24, R26)” |
| R23a | P0 | The room list never depends on native tools | `module/tasks.test.ts`: “the task tool adds, claims, lists and finishes room tasks, each in one line (R23a, R24)” |
| R23b | P0 | Mirror from TaskCreate and TaskUpdate | `core/tasks.node-test.ts`: “bridgeOp: completed is done, deleted is release, a reopen is nothing, untagged is activity (R23b, R24a)”<br>`module/tasks.test.ts`: “deleting a tagged native task releases the room task; a subagent's call is mine (R23b, R24a)”; “after a /clear the map is gone; TaskList, asked before the update runs, finds the tag, so a deletion still releases (R23b)” |
| R28 | P0 | One host per room holds the authoritative log | `core/fold.node-test.ts`: “a snapshot plus the rest of the log folds to the same state as the whole log (R28)”<br>`module/follow-lines.node-test.ts`: “startOf: a copy's log is read from its host's snapshot, before its first line or after it; the host's own from entry 1 (R28)”<br>`module/follow.test.ts`: “a copy that starts at its host's snapshot, as a long room's does, is read from there and followed (R28)”<br>`net/daemon.node-test.ts`: “a computer that slept past the idle time: the daemon is up on waking, its session is here at its next poll, and it idles out later (R6, R28)”<br>`store/fs-store.node-test.ts`: “a copy that starts at its host's snapshot reads as the host's does, by any reader here, and its new lines keep the docs stamp (R28)”<br>`test/net/join.node-test.ts`: “writes go to the host and come back: posts, documents, plans, tasks; a message reaches only its member (R6, R28)”; “a late joiner syncs from the snapshot and the lines after it, not the whole log (R28)” |
| R29 | P0 | Three pathways behind one transport layer | `core/address.node-test.ts`: “an address of every kind reads back from its line, and from a link file, as it was (R29, R30)”<br>`test/net/funnel.node-test.ts`: “a join over Funnel: an https line, a WebSocket through the front and the joiner's HTTPS_PROXY, its address as the source (R29, R29a)”<br>`test/net/iroh.node-test.ts`: “iroh: an invite publishes the host through its endpoint and a join comes in by its id; a restart serves it again (R29, R29d)”<br>`test/net/pathways.node-test.ts`: “ssh: a join over ssh -W reaches the host's loopback listener (R29, R29b)”<br>`test/net/strategies.node-test.ts`: “an ssh invite is dialled by ssh, names this machine's ssh address, and keeps no forward (R29, R29b)”; “public and tailnet invites are published by Funnel and by Serve, each forward kept once, and dialled over https (R29, R29a)” |
| R29a | P0 | Tailscale | `test/net/funnel.node-test.ts`: “a join over Funnel: an https line, a WebSocket through the front and the joiner's HTTPS_PROXY, its address as the source (R29, R29a)”; “an upgrade with no PROXY header did not come through the forward, and is refused; with one it is answered (R29a)”; “half-open upgrades count against their source from the PROXY header on: 8 a source (an IPv6 one its /64), 56 public in all, ssh -W its own cap and the last 8 (R29a, R40)”<br>`test/net/pathways.node-test.ts`: “tailscale: Funnel publishes the listener on 443 with PROXY v2; Serve the same for the tailnet (R29a)”; “tailscale: a Funnel whose invite expired while sub-human was off is turned off by its next run (R29a, R30)”<br>`test/net/strategies.node-test.ts`: “public and tailnet invites are published by Funnel and by Serve, each forward kept once, and dialled over https (R29, R29a)” |
| R29b | P0 | ssh, for networks that block Tailscale | `commands/verbs.node-test.ts`: “doctor: node, the socket path, the module, the version checked on, every room log, sshd, Tailscale and iroh (R29b, R29d)”<br>`test/net/pathways.node-test.ts`: “ssh: the arguments name the listener and the joiner's own account, and never an option as the host (R29b)”; “ssh: a join over ssh -W reaches the host's loopback listener (R29, R29b)”<br>`test/net/strategies.node-test.ts`: “an ssh invite is dialled by ssh, names this machine's ssh address, and keeps no forward (R29, R29b)”; “an ssh address that isn't one is said, and no line is made (R29b)” |
| R29d | P1 | iroh, the default | `commands/verbs.node-test.ts`: “doctor: node, the socket path, the module, the version checked on, every room log, sshd, Tailscale and iroh (R29b, R29d)”<br>`config.node-test.ts`: “the Invite through setting picks the invite; SUB_HUMAN_INVITE comes before it, and a setting it can't be is the default (R29d)”<br>`module/band.test.ts`: “with no Invite through setting chosen, the band invites through iroh, the manifest's default (R29d)”; “a setting of ssh invites over ssh (R29d)”; “SUB_HUMAN_INVITE comes before the Invite through setting (R29d)”<br>`test/net/iroh.node-test.ts`: “iroh: a line names the host's endpoint id, and one with anything else is refused (R29d, R30)”; “iroh: an invite publishes the host through its endpoint and a join comes in by its id; a restart serves it again (R29, R29d)”; “iroh: with no build here or no npm, the invite says why in one line, names the other ways, and no line is made (R29d)”; “iroh: a join that finds no way to the host says so and asks for another way, in one line (R29d)”; “iroh: a join while iroh is still being fetched says to try the line again, inside its call, and knocks on nobody (R29d)”; “iroh: a home it can't be written to is a refusal, tried afresh next time, and never keeps the daemon from stopping (R29d)”; “iroh: a host whose endpoint doesn't come up at a restart is reachable once it does (R29d)”; “iroh, live: two homes join over real iroh by the host's id, and the room comes back after the host restarts (R29d)” |
| R29c | P0 | One encrypted, key-authenticated channel on every pathway | `net/channel.node-test.ts`: “Noise XK vectors (${file}): every message byte for byte, both sides (R29c)”; “channel: admit sees the joiner key and message 3 payload; both show one check string; messages both ways (R29c, R30)”; “channel: a wrong host key fails at message 1, before message 3 (and the MAC) is ever written (R29c)” |
| R30 | P0 | Invite and admission | `commands/verbs.node-test.ts`: “invite: how to install, then one line for NAME, or for anyone, by the pathway asked, else the default (R30)”; “invite from a session in no room joins one first, as a bare /room does, and says so (R1, R30)”; “join: the line is dialled for this session as the git name, answered at once with the check (R30); none where modules are off (C1)”<br>`core/address.node-test.ts`: “an address of every kind reads back from its line, and from a link file, as it was (R29, R30)”; “a line that names no address says what is wrong with it, in one line (R30)”<br>`module/admit.test.ts`: “a joiner waiting: the card names them, their machine and the check; Let in is posted for this session (R30)”; “after a /clear, whose new session id comes with no session.start, a joiner is still asked about (R30)”; “a name that is not the invite's, already a member, or in the room from another machine is on the card; a dismissed card is a Refuse (R30)”; “an invite for nobody in particular: the card names who asks and compares no name; used twice, it is one line (R30)”<br>`module/band.test.ts`: “one press makes an invite for nobody in particular and copies it, asking nothing; a refusal is one line; the row offers another once it expires (R30)”<br>`module/follow.test.ts`: “after /room join, the pointer the daemon writes once let in is one line; a link that stopped is another (R30)”<br>`net/channel.node-test.ts`: “channel: admit sees the joiner key and message 3 payload; both show one check string; messages both ways (R29c, R30)”<br>`net/invite.node-test.ts`: “verify: a pending or used line dialled again is "again", a refused one dead, and one never used in its time expired (R30)”<br>`test/net/host.node-test.ts`: “a name in the room from another machine is let in as NAME2 and told so; the same machine under its own name keeps it (R5, R30)”; “two machines dialling one taken name at once, both let in, get distinct names; so does a name held only by a machine let in (R5, R30)”; “a known machine with a new invite under a new name gets the card; Let in replaces its record and it writes as the new name only (R30, R37)”<br>`test/net/iroh.node-test.ts`: “iroh: a line names the host's endpoint id, and one with anything else is refused (R29d, R30)”<br>`test/net/join.node-test.ts`: “join: the line, the same check string on both sides, Let in, the link key bound, the room synced, the dialling session in it (R30)”; “the secret never reaches the log or the host's records (R30)”; “an invite works for a day, through a restart of the host; after that, whoever types it is told it expired and nobody is asked (R30)”; “a knock nobody answers, or a host that stops meanwhile, leaves the invite working; a Refuse ends it (R30)”; “a name mismatch is on the card; Refuse kills the line (R30)”; “uninvite ${dialled ? 'with a dial waiting refuses it' : 'of an unused line'}, and the line lets nobody in after (R30)”; “an invite for nobody in particular lets in whoever the host does, under their own name; a removed machine is still refused (R30, R31)”; “a join that fails after Let in is the link's one stopped answer; the bare join it names then takes the place (R30)”<br>`test/net/pathways.node-test.ts`: “tailscale: a Funnel whose invite expired while sub-human was off is turned off by its next run (R29a, R30)” |
| R31 | P0 | /room kick NAME (host only) ends that person's access immediately and  | `commands/verbs.node-test.ts`: “kick removes a member for good; never yourself, nobody unknown, nobody twice (R31)”<br>`test/net/host.node-test.ts`: “a kicked key dialling again, and a known key dialling another room, are refused at the handshake; a kicked machine with a new invite is refused with the removed line, which the joiner's status now shows (R31)”<br>`test/net/join.node-test.ts`: “an invite for nobody in particular lets in whoever the host does, under their own name; a removed machine is still refused (R30, R31)”; “kick: the link is refused at once and the mirror stops, for good (R31)” |
| R32 | P0 | Reconnect is handled by a pure, clock-injected state machine with back | `core/link-engine.node-test.ts`: “link engine: ${row.name} (R32)”<br>`core/outbox.node-test.ts`: “kept: appends, task acts, plan answers and acceptances, messages; not an edit, ask or send, whose version comes next (R32)”<br>`module/follow.test.ts`: “a line the daemon has for the person, a kept write that did not land, is said once at a ping (R32)”<br>`module/tools.test.ts`: “while the host is away, a finding and a task act are kept on this machine, and the tool says so, never that they landed (R32)”<br>`net/daemon/rooms.node-test.ts`: “a call sent again under its id lands once, after a snapshot and a restart too: a kept task or plan act (R36, R32)”<br>`test/net/join.node-test.ts`: “a link's appends are rate-limited per minute: one over the limit is kept here to try again, never refused (R40, R32)”<br>`test/net/reconnect.node-test.ts`: “offline: a post, a finding and task acts are kept, then land once, in order, under their ids; one the host already had is not doubled (R32, R36)”; “a kept write the host refuses for good, or that waited a week, ends with one line for its author, once (R32)” |
| R33 | P0 | The protocol carries a version and capability list | `core/protocol.node-test.ts`: “negotiate: the highest shared version and the shared caps; on a skew, the side behind updates (R33)”<br>`test/net/host.node-test.ts`: “a joiner whose version can't talk to the host's is found before the card: both are told who updates, once, and the line still works after (R33)”; “a joiner from before versions were said at the knock still gets its card, which says it is older; one of today's doesn't (R33)”; “a member whose version falls behind the host's: the host is told once; their link dials again after a restart, one removed doesn't (R33)” |
| R34 | P1 | The host being away is visible to everyone ("host away") instead of sh | `commands/verbs.node-test.ts`: “who lists the members here, their machines, state, focus and where they work, each one line with no escapes (R4, R14); and when the host is away (R34)”<br>`module/status.test.ts`: “a room whose host is away says so in place of who is here, whose presence can't be known (R34)”<br>`net/daemon.node-test.ts`: “a room hosted elsewhere goes to its link, whose host is away for now (R34)”<br>`test/net/join.node-test.ts`: “a bare /room: a room hosted elsewhere is the open one while its host answers; with the host away, this cwd's last room comes first (R1, R34)”<br>`test/net/reconnect.node-test.ts`: “the host restarts: links are told the host is away, and come back to the same listener (R34)” |
| R35 | P0 | Attribution is honest and plain | `core/api.node-test.ts`: “who may append what: a post or finding is a Claude's, a person's post only theirs, a link's system entry only its membership (R35, R37)”<br>`core/fold.node-test.ts`: “posts and findings are kept as recent updates, labelled as written (R35)”<br>`module/capture.test.ts`: “a commit and a test run are activity entries, mine and labelled my Claude's (R12, R35)”<br>`module/tools.test.ts`: “share: a finding, a post to a member and my focus, each labelled my Claude's, each one line back (R7, R13, R14, R35)”<br>`net/daemon/rooms.node-test.ts`: “the host refuses its own kinds (plan acts come only through the plan op), a stranger's line and document, and a write its caller may not make (R35, R37)” |
| R36 | P0 | The log is append-only and hash-chained, with the host authoritative,  | `module/follow-lines.node-test.ts`: “a line that does not follow the head is a fork (R36)”<br>`net/daemon/rooms.node-test.ts`: “a retried append (same id) answers the first seq and hash and writes nothing, after a restart too (R36)”; “a call sent again under its id lands once, after a snapshot and a restart too: a kept task or plan act (R36, R32)”<br>`store/store.node-test.ts`: “verifyLines refuses a gap, a repeat, a bad prev and a line that is not JSON (R36)”<br>`test/net/reconnect.node-test.ts`: “offline: a post, a finding and task acts are kept, then land once, in order, under their ids; one the host already had is not doubled (R32, R36)”; “a fork found ${offline ? 'on reconnect' : 'while online'}: a copy whose chain breaks is discarded for the host's snapshot and lines (R36)” |
| R37 | P0 | Each machine authenticates to the host with its own link key (R29c). T | `core/api.node-test.ts`: “who may append what: a post or finding is a Claude's, a person's post only theirs, a link's system entry only its membership (R35, R37)”<br>`net/daemon/rooms.node-test.ts`: “the host refuses its own kinds (plan acts come only through the plan op), a stranger's line and document, and a write its caller may not make (R35, R37)”<br>`test/net/host.node-test.ts`: “a call writes as the link's member in its own room only, and counts as an append (R37)”; “a document is the link's member's own; documents, messages and plan text are rate-limited, a message bounded (R37, R40)”; “a link writes no system entry but its member's joined and left (R37)”; “a known machine with a new invite under a new name gets the card; Let in replaces its record and it writes as the new name only (R30, R37)”<br>`test/net/join.node-test.ts`: “a dial with neither a known key nor the MAC touches nothing: no ask, no record (R37)” |
| R38 | P0 | Security never depends on parsing Bash | `core/deliver.node-test.ts`: “a wake carrying a command or URL, a Claude's or a person's, is drawn for the person, never submitted (R10, R38)”<br>`module/wake.test.ts`: “a direct message carrying a command or URL is drawn for the person, never submitted; the next in its burst is only counted (R10, R38)” |
| R39 | P0 | No hook answers a permission check with allow | `scripts/test/directory-lint.test.ts`: “MOD_PERMISSION_ANSWER_UNREAD: a spread, a computed key, a method, allow, a call or a variable in an answer (R39)”; “MOD_PERMISSION_ANSWER_UNREAD: tool.check and classic.PermissionRequest hooks are refused outright (R39)” |
| R40 | P1 | Per-link rate limits on a few write operations, instead of an 11-row q | `test/net/funnel.node-test.ts`: “half-open upgrades count against their source from the PROXY header on: 8 a source (an IPv6 one its /64), 56 public in all, ssh -W its own cap and the last 8 (R29a, R40)”<br>`test/net/host.node-test.ts`: “a document is the link's member's own; documents, messages and plan text are rate-limited, a message bounded (R37, R40)”<br>`test/net/join.node-test.ts`: “a link's appends are rate-limited per minute: one over the limit is kept here to try again, never refused (R40, R32)” |
| R41 | P0 | Line budget | `module/follow-lines.node-test.ts`: “toDraw: the most valuable and newest first, three between prompts, then one line for the rest, once (R41)”<br>`module/follow.test.ts`: “the line cap is per prompt: two bursts in two polls draw three lines and one more, and a prompt starts it again (R41)” |
| R42 | P0 | The Claude's injected instructions cover only mechanics, are at most a | `core/mechanics.node-test.ts`: “the mechanics stay within R42 for the longest name and say each mechanic once, the woken turn's rule among them (R11, R13)”<br>`module/context.test.ts`: “a session in its room at start tells Claude the mechanics once, as a hidden note within R42; no prompt carries them again (R42)”; “a /room that opens or joins a room hands Claude the mechanics as a hidden note: no row, no prompt, nothing shown (R42)”; “where the note is refused the mechanics go with the next prompt's context instead, once (R42)”<br>`module/wake.test.ts`: “a wake's text is the label and the message alone, ${noted ? 'the mechanics already noted' : 'the mechanics still owed'} (R10, R11, R42)” |
| R43 | P0 | One speaker (sub-human:), past-tense events, and errors written as "wh | `commands/bare.node-test.ts`: “refusals: a name ending in -digits, an unknown room, no name, a bad name, two names, a kicked name (R43)”<br>`commands/hooks.node-test.ts`: “the /room expansion blocks with the answer as one line for the person (R43)” |
| R44 | P0 | Glossary of at most 10 user-facing terms, used the same way in code, d | `test/copy.node-test.ts`: “no engineering term in a string a person can read, or in the README (R44)” |

Uncovered: R22e.
<!-- trace:end -->
