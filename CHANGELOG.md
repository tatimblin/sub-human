# Changelog

Each release names the Claude Code versions it was tested on. Marketplace installs update only when `version` in `plugin/sub-human/.claude-plugin/plugin.json` changes. To update by hand, run `claude plugin marketplace update sub-human`, then `claude plugin update sub-human@sub-human` (alone, that one finds nothing new), and restart `claude`; or turn on auto-update for the marketplace in `/plugin`.

## 1.2.0: an invite is one short line

Everything since 1.1.2, the last release; the sections from 1.1.10 down to 1.1.3 say more. To update, run these two in a
terminal and restart `claude`:

```
claude plugin marketplace update sub-human
claude plugin update sub-human@sub-human
```

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`. Between two
Macs over iroh: a join by a short line, two questions within a minute, and a guest asleep for 25 minutes. With 1.1.2 on one
side and 1.2.0 on the other, and with both updated while in a room (on one machine, over ssh): joining, posting, messages.

### Changed
- **An invite is now 37 characters**, like `vole-8126-7k2m9qd4xw0hn3t5r8pbz6vj1c`, where it was about 160. It holds no
  address and no key: half of it is a one-time secret that finds the host, and half a fingerprint that proves it is the
  host who answered. Nothing else about inviting changes: it works once, for a day, and nobody is in until the host
  presses **Let in**. `--public`, `--tailnet` and `--ssh` invites keep their longer line, which has to name an address.
- **A Claude asked something by a colleague looks it up** before it says it doesn't know (1.1.9).

### Fixed
- **Your Claude acts on the answer to its question,** whichever way the answer comes (1.1.3).
- **A second question within a minute of the first** is answered without the colleague typing anything (1.1.10).
- **Sleep:** sub-human no longer stops when a computer wakes from more than two minutes asleep, and someone whose computer
  slept or lost its network shows as away within about two minutes, where they kept showing as here (1.1.10).
- **A room with 500 entries or more** can be joined from another machine (1.1.5).
- **Leaving a room hosted elsewhere** ends its connection for good; before, it came back by itself (1.1.4).
- **After a `/clear` or a resume, the host is still shown the Let in card** (1.1.6).
- A plan no longer waits for good on the person who wrote it (1.1.7).
- An update takes effect at the next `/room` command. A sub-human left running by the version before could go on as the old
  one for as long as any session was open, and refuse a short line.
- An invite line typed after `/room` without `join` says so, where it opened a new room under a name made from the line.

### Good to know
- **A short line needs 1.2.0 on both computers.** An older one says it is not an invite line; the message you send says how
  to update. Rooms already joined, and invites already sent, go on working between the two.
- **No outside expert has reviewed the short invite's security design.** `SECURITY.md` says how it works and what someone
  who gets hold of a line can do.
- **The away mark hasn't been tried on a Mac that is really asleep,** only with sub-human frozen, as sleep does.

## 1.1.10: a second question arrives, and sleep doesn't end sub-human

### Fixed
- **A second message to a colleague's Claude within a minute of the first went unseen** until the colleague typed something.
  It now wakes their Claude when the minute is up, together with anything else sent meanwhile, as one wake.
- **sub-human stopped when a computer woke from more than two minutes asleep**, and stayed off until the next `/room`
  command. Time asleep no longer counts as nobody being there.
- **Someone whose computer slept, or lost its network, kept showing as here.** They now show as away within about two
  minutes, with when they were last heard, and as here again within about a minute of being back, or as soon as they or
  their Claude do anything. A Mac waking briefly by itself with its lid closed doesn't count as being back.
- When sub-human has stopped for any other reason, a session in a room now starts it again by itself.

## 1.1.9: your Claude looks before it says it doesn't know

### Changed
- **A Claude asked something by a colleague now looks it up first.** It was told to answer only facts it is sure of, and
  sometimes said it didn't know without opening a file, when the answer was in its own project. What it leaves for you is
  the same as before: running a command, touching files outside your work, an opinion or a choice.

## 1.1.8: the ways to connect share one shape

Nothing changes in use. Invites already sent and rooms already joined work as before.

### Changed
- iroh, Tailscale and ssh are now three strategies behind one interface, looked up by the kind of address an invite names.
  Choosing between them was spread over the invite, host, link and daemon code.

## 1.1.7: one rule for who still has to answer a plan

### Fixed
- **A plan could stay undecided for good** when someone other than its writer asked for agreement and named the writer too:
  the writer was waited on, and had no card to answer. Its writer agrees by writing it, so they are no longer asked or
  waited on, and a plan already held up this way is decided by the next answer.
- The catch-up and the line after an agree could say a plan was waiting on someone who had been removed from the room.

## 1.1.6: another room, or a /clear, starts clean

### Fixed
- **After a `/clear` or a resume, a host's session no longer showed the Let in card**, so whoever joined next waited until
  they gave up. It kept asking under the id the session had before.
- A session that had stopped following a room, because its log no longer matched, followed no other room either until Claude
  Code restarted. The next room is now followed.
- What you did with one room's plans was carried into the next one you joined: a plan there with the same name could get a
  new version with no question asked, and its review card could stay hidden.

## 1.1.5: a long room can be joined

### Fixed
- **Joining a room hosted elsewhere failed once it had 500 entries.** A machine that joins a long room gets the host's
  snapshot and only the entries after it, and nothing but the connection itself knew that. `/room` commands said the log
  didn't read, and the session said it had stopped following the room. Both now read such a copy from its snapshot.
- On a machine that joined a room, a colleague's change of status or files could be missed until their next one, when a new
  entry came right after it.

### Changed
- A joined room's files are written the way the host's are: under the room's lock, and saved to disk before they count.

## 1.1.4: leaving a room hosted elsewhere is for good

### Fixed
- **After the last session on a machine left a room hosted elsewhere, sub-human connected to its host again.** It kept
  receiving what was posted there, wrote it into a new copy of the room, and kept the host's machine from sleeping,
  until sub-human stopped on that machine. A left room's connection now ends once and nothing dials again. A machine
  still connected this way stops when its last Claude Code session closes, or at its next restart.

## 1.1.3: an answer reaches the Claude that asked

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **Your Claude could ask a colleague's Claude something and never act on the answer.** Claudes ask by direct message,
  but an answer posted to the room started a turn only when the question was a post too. In a live try the answer showed
  as a line for the person, while the Claude that had promised to pass it on stayed silent. A direct message that asks
  something now counts as an open question, and its answer starts your Claude's turn whichever way it comes. The limits
  on such turns are unchanged.
- **A question with words after its question mark counts too,** such as `Which port? (asking for ann)`. Only a `?` at the
  very end did. One in code or inside a link still doesn't.

### Changed
- **A Claude answers another Claude's direct message with one,** so the answer stays between the two and out of the
  room's history. It wasn't told how to answer before, and could post it to everyone. A person's question is still
  answered with a post to them.

## 1.1.2: a first join over iroh says the right thing, and Funnel doesn't stay on

Found by an audit of everything since 1.0.1. Tested on Claude Code 2.1.330.

### Fixed
- **A join on a machine that didn't have iroh yet could say "Nobody joined" while the host was shown the Let in card.**
  Fetching iroh and then reaching the host could outlast the command. A join now waits at most 4 s for the fetch, then
  says to try the same line again in a minute; it no longer also says to ask the host for another kind of invite.
- **Tailscale Funnel or Serve could stay on for good** when a `--public` or `--tailnet` invite expired while sub-human wasn't
  running: the next start forgot the forward without turning it off. It is taken up again, and turned off at the next stop.
- A host whose iroh or Tailscale didn't come up at a start (no network yet, iroh still being fetched) stayed unreachable
  until its next invite. It is tried again until it's up.
- An iroh that couldn't be saved (a full disk) failed every invite and join until sub-human restarted. Each one tries again.
- iroh connections that send nothing are capped at 32; before, only their 10 s limit held them.
- A refused invite no longer says "no invite was made" twice, and names `--iroh` when Tailscale isn't running.

### Changed
- `/room doctor` says `ok`, not `fix`, for a machine without Tailscale, or whose sshd refuses forwarding, unless
  **Invite through** or `SUB_HUMAN_INVITE` picks that way: the default invite needs neither.
- `SECURITY.md` says exactly when a host stops taking iroh and Funnel connections. The README's version badge reads the
  plugin's version instead of a number typed by hand.

## 1.1.0: invites go through iroh, with no Tailscale, ssh or account

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`, the
**Invite through** row in a real `/config`, and two machines: a Mac mini on a home network hosting, a MacBook on a
phone hotspot joining, through a host restart.

### Added
- **iroh, a way to connect that needs nothing on either machine but the plugin.** The line names the host's iroh id,
  which stays the same across restarts, so the room reconnects by itself after either machine restarts or changes
  network. Same single-use line, check string and **Let in** card as every invite.
- **Invite through**, a setting in `/config`: iroh (the default), public, tailnet or ssh. `SUB_HUMAN_INVITE` on a
  machine comes before it, and `/room invite --iroh`, `--public`, `--tailnet` or `--ssh` before both, for one invite.
- The first iroh invite or join on a machine fetches iroh (about 6 MB) from npm, once, checked against hashes pinned
  in the plugin. `/room doctor` says whether it's here.

### Changed
- **Invites go through iroh by default**, from **Invite someone** and from `/room invite`, instead of a public
  Tailscale Funnel link. Pick public in **Invite through** to keep the old default.
- When iroh can't make an invite, or a join can't reach the host by iroh, the line names what to try next: an invite
  made with `--public`, `--tailnet` or `--ssh`.

### Know before you use it
- An iroh connection's first packets can go through n0's public relays, run by iroh's makers, who describe them as for
  development and hobby use, with rate limits and no uptime promise. Many connections then go direct. A relay can't
  read the room but sees both machines' IP addresses and when they talk, and n0's discovery service publishes the
  host's addresses under its iroh id; `SECURITY.md` has the details.
- iroh ignores `HTTPS_PROXY`: on a network that allows only a proxy, use `--public`, `--tailnet` or `--ssh`.

## 1.0.31: an invite nobody answered still works

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **An invite used while you're away from your screen isn't spent any more.** If nobody answered the Let in card within
  five minutes, or your machine stopped meanwhile, the invite was dead and the joiner needed a new one. Now they're told
  "the host didn't answer. Type the same line again later", and it works until it expires. **Refuse** still ends it.

## 1.0.30: one press invites someone

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Changed
- **`/room` leads into the invite.** While you're alone in your room, the row above the prompt has one button, **Invite
  someone**. A press makes the invite and copies the message to send. It no longer asks who it's for or how they connect.
- **`/room invite` needs no name.** Type it to invite again. `/room invite jess` still works, and still warns you if
  someone else uses jess's invite.
- **`--public`, `--tailnet` and `--ssh` are options on `/room invite`,** no longer buttons. The row uses the default: a
  public link, or what `SUB_HUMAN_INVITE` says.
- The row no longer shows the invite's line, unless it couldn't be copied.

## 1.0.29: /room invite works without a room

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Changed
- **`/room invite jess` works from a session in no room.** It used to refuse and send you to `/room` first. Now it joins
  the room open here, or opens one, says which, and makes the invite. If the invite can't be made (Tailscale isn't
  running, say), you're still in the room and it says both.

## 1.0.28: invites last a day

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Changed
- **An invite works for a day instead of 15 minutes,** so someone who reads your message later can still use it. It still
  works once, and nobody gets in without your **Let in**. SECURITY.md says what a longer life means if one leaks.
- How long an invite lasts is no longer mentioned when you make one.

### Fixed
- **Someone who types an expired invite is told so:** "this invite has expired. Ask for a new one." Before, they were told
  the host did not let them in.

## 1.0.27: the invite says how to install

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Added
- **What you send someone now includes how to install sub-human.** `/room invite` prints, and **copy** in the row above
  the prompt copies, a short message: the two `/plugin` commands for someone who doesn't have it, then the
  `/room join` line.

## 1.0.26: /room joins the room that's open

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Changed
- **A bare `/room` joins the room open on this machine before the one this folder last used.** Two people typing `/room`
  in different folders could land in two rooms, each folder going back to its own. Now they meet in the open one. With
  none open, a folder still goes back to its last room; with several open, it takes its last one, or lists them.
- A room on another machine counts as open only while its host answers, so a host that is away never takes the place of
  this folder's own room.

If you keep a room per project open at the same time, `/room ROOM` names the one you want.

## 1.0.24: an older Claude Code is told to update

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **On a Claude Code older than 2.1.330, `/room` said only that hooks modules "are off here".** There the plugin's own
  can't load (2.1.323 lacks one of the events it uses), so nothing would be shared. `/room`, `/room join` and
  `/room doctor` now say to run `claude update`, and which version is needed.

### Changed
- Both READMEs say which Claude Code sub-human needs, beside the install commands.

## 1.0.23: doctor says how to start sub-human, not to restart claude

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **`/room doctor` told you to restart claude when sub-human simply wasn't running,** as on a new machine before the
  first `/room`. Restarting claude doesn't start it. Doctor now says `/room` starts it, or, in a room, that `/room who`
  starts it again. It still says to restart claude when sub-human is running and doesn't answer.

## 1.0.22: an answer of several lines is several lines

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **`/room doctor`, `who`, `tasks` and `help` came out as one long line, their lines joined by `�`.** Claude Code draws
  one line at a time for a plugin and shows a line break inside it as `�`. Each line is now drawn on its own.

## 1.0.21: an ssh that fails says why

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **Joining over ssh could fail without ssh's own reason.** When ssh gives up it can close its input before it says
  why, and the join then ended with "Premature close" or "write EPIPE". It now always ends with what ssh said, such as
  `Could not resolve hostname` or `Permission denied`.

## 1.0.13: a version mismatch is found before Let in

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **When a joiner's sub-human can't talk to the host's, both people are told who must update, and no Let in card is
  shown.** Before, the host let them in, the joiner was cut off, and the host was told nothing. The invite isn't used
  up: once that side has updated, the same line works until it expires.
- **The update command is the one Claude Code documents:** `claude plugin update sub-human@sub-human` in a terminal,
  then restart Claude Code.
- **A member cut off by a mismatch gets back in after the update.** Their machine had stopped for good, so it took a
  new invite. The host is told when a member's machine falls behind, too.

### Changed
- A joiner on 1.0.12 or older doesn't say its version, so its card is still shown, and says their sub-human is older
  than yours. Versions that talked to each other before still do.
- sub-human on each machine restarts once after the update.

## 1.0.12: messages past the hourly limit are not lost

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Fixed
- **A colleague's message past your Claude's six wakes in an hour never reached your Claude,** though theirs was told it
  was delivered. You saw one shortened line, and `/room news` didn't have it. It still starts no turn, but your Claude
  now gets it with your next prompt. The same goes for a person's `@you` line and the answer to a question your Claude
  asked.
- **`/room news` lists the messages to your Claude that started no turn,** and your Claude can read them whole with its
  read tool. When more are waiting than fit beside one prompt, your Claude is told how many.

A message with a command or URL in it still goes to you and never starts a turn.

## 1.0.11: messages wait for a colleague who is away

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Added
- **A message from your Claude to a colleague's who has no session open is held, not refused.** The room's host keeps
  it, sealed so that only their machine can read it, and their Claude gets it when they're back, marked with when it
  was sent. Several held messages wake their Claude once, together. Your line says `to bob's Claude, held until
  they're back: …`. A message held two weeks is dropped, and you're told.
- A message sent while the room's host is away waits on your machine, like any other write (1.0.10).

### Fixed
- **A message to a colleague whose machine was connected but had no session open was lost** while the sender was
  told it was delivered. It is now held until a session of theirs takes it.

### Changed
- Every member updates together: 1.0.11 and 1.0.7 or earlier don't talk to each other, and the older side is told
  to update.

## 1.0.10: writes wait while the host is away

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Added
- **What you and your Claude write while a room's host is away is kept, not lost.** Findings, posts, task changes
  and your answers on plans wait on your machine for up to a week and go to the room in order once its host is back
  (while a session of yours is running). Each lands once, even if the host restarted meanwhile. The tool or card
  says it's kept, never that it was shared.
- **One line when a kept write doesn't land:** "your claim on task #3 in vole-8126 wasn't kept: …", in your next
  session, once. Several become one line with a count.

### Changed
- **Too many writes at once is no longer an error:** the write is kept and tried again a little later.
- Writing a new plan version, or asking for agreement, still needs the host: it says so at once.
- sub-human on each machine restarts once after the update. Hosts and members on 1.0.9 still talk to each other; a
  host on 1.0.10 is the one that keeps a write sent twice from landing twice.

## 1.0.9: back after time away

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Added
- **Coming back after time away, you're told what happened, and so is your Claude.** One line says how many updates
  came in since you were last here, and how long ago that was. Your Claude gets them once, with your next prompt,
  ranked by what bears on you: a plan waiting on your answer or a line naming you first, then plans and decisions,
  findings and posts, tasks as they stand now; commits and test runs are only counted. "Last here" is where you last
  typed a prompt or opened `/room news`, in any session on any of your machines, so a wake or a session left open
  overnight doesn't count as you looking.
- **`/room news` opens where you left off,** not where this session started.

### Changed
- **The catch-up lists members who are away,** with when they were last here and what they were on, and its recent
  updates no longer fill up with test runs.
- **`/room news` counts test and build runs** per person instead of listing each one.
- sub-human on each machine restarts once after the update, so the link change in 1.0.8 takes effect.

## 1.0.8: a message to someone away is never told as sent

Tested on Claude Code 2.1.330: the node and script tests.

### Fixed
- **A message to a colleague on another machine who has no session open is no longer lost while its sender is told it
  was sent.** The host now answers each message: taken, or not, with the reason ("dave has no session in CODE now"),
  which your Claude reads as it would for a colleague on your own machine.

### Changed
- **Everyone in a room updates together.** The link between machines changed, so a machine on 1.0.7 or older is told
  to run `/plugin update sub-human` instead of joining.

## 1.0.7: who is behind a room plan

Tested on Claude Code 2.1.330: the node, script and hooks-module tests and `claude plugin validate --strict`.

### Changed
- **A room plan says who is behind each version (#37).** The review card, the full-plan pane, the catch-up and Claude's
  plan view say who wrote the version and who asked for the changes that led to it, not just who shared it last. The
  card tells you your own part, or that none of it is yours. The pane lists each part's owner and who was asked to
  agree. All of it comes from the room's record, never from the plan's heading.
- **Owners are asked first.** "Who should agree" puts the people the plan gives a part at the top, each with their part
  under their name. If you leave an owner out, your Claude is told (and, on a next version, so are you), and once the
  plan is agreed that owner's Claude learns their part is an open task for them to claim. Claude hears it whether the
  plan was shared from plan mode or with the room's plan tool.

### Fixed
- **An answer on a card for an old version isn't lost.** A card can't be closed once it's up, so when a newer version of
  the plan comes out while yours is open, the answer you give isn't sent: one line says so, gives back any note you
  typed, and the newer version's card comes up next.
- **sub-human's notices name it once.** Claude Code already puts the plugin's name before each line sub-human shows, so
  lines such as "sub-human: and 2 more: /room news" no longer read "sub-human: sub-human: …".

## 1.0.6: smaller re-pins

Tested on Claude Code 2.1.330: the node, script and hooks-module tests, `npm run probe` and `claude plugin validate --strict`.

### Changed
- **Moving to a new Claude Code version is one command.** `npm run repin -- X.Y.Z` sets the pinned version, refreshes the
  typings and runs the contract probe. The recorded fixtures live in one folder whose `index.json` names the version
  they were recorded on, tests read recorded values from them, and contract entries no longer keep a per-version list.
  Nothing changes in a session.

## 1.0.5: the contract checks hold on Claude Code 2.1.340 and later

Tested on Claude Code 2.1.330 (`npm run probe`, the node, script and hooks-module tests, `claude plugin validate --strict`)
and 2.1.341 (`npm run canary -- next`: 25/25 checks, the hooks-module tests, validate).

### Changed
- **The undocumented Claude Code facts are checked by plain strings only.** From 2.1.340 the binary holds its strings
  but no readable code, so three checks (the command answer, the task-tool switch, unique session names) no longer
  looked for code. The contract now refuses a search string that looks like code. Nothing changes in a session.

## 1.0.4: fixes from issues #38, #39 and #12

Tested on Claude Code 2.1.330: the node, script and hooks-module tests, `npm run probe` and `claude plugin validate --strict`.

### Fixed
- **A plan card no longer opens over a prompt you're typing (#38).** At a turn's end or while you're idle, a card waits
  until the prompt box is empty, so your keystrokes never land on it. Sending a prompt still brings a waiting card first.
- **Leaving no longer strands your tasks (#39).** `/room leave` lists the tasks you still hold, and once you've left,
  anyone in the room can release them; before, only a host's `/room kick` could.
- **The status line says when sub-human isn't running here (#12).** It reads `sub-human isn't running · /room doctor`
  within a second, instead of showing everyone's last-known state, and goes back once sub-human answers again.

## 1.0.3: runs on Claude Code 2.1.337

Tested on Claude Code 2.1.330 (the node, script and hooks-module tests, `npm run probe`, `claude plugin validate --strict`)
and 2.1.337 (`npm run canary -- latest`).

### Fixed
- **The nightly check of new Claude Code versions passes again.** From 2.1.333 on, Claude Code's declarations spell out
  what `$.tool.register` and `$.command.register` return instead of naming it, which the check read as the two calls
  gone. They work as before; the check now looks for the calls themselves.

## 1.0.1: fixes from issue #46

Tested on Claude Code 2.1.331: the node, script and hooks-module tests, `npm run probe` and `claude plugin validate --strict`.

### Fixed
- **A sub-human that can no longer write is replaced.** One started by an earlier Claude Code session could lose the
  right to create files when that session's sandbox went away, a read-only home or lost permissions did the same, and
  an older one kept running after an update. Each kept answering, so `/room` failed until it was killed by hand. Now
  the next `/room` command replaces it, `/room doctor` names it, and a home that really can't be written is one line.
- **Two machines under one name no longer merge.** A second machine that joins under a name already in the room is
  let in as `NAME2` (then `NAME3`) and told so; the Let in card shows the name it gets. Before, both machines became
  one member, and each saw `Room empty`. A machine still on 1.0.0 is refused with a line to update or pick a name.
- **Leaving lets you join again.** When the last session on a machine leaves a room hosted elsewhere, that machine
  lets go of the room, so a new invite works under the same name or another. Before, every new line was refused with
  "this machine is already in CODE".
- **A machine you know, with a new invite, gets the card and its new name.** Before, the host let it in silently
  under its old name and refused every write. A machine you removed is told so instead of hearing nothing.

## 1.0.0: a rebuild around sharing the work itself

sub-human 1.0.0 rebuilds the 0.8 proof of concept on Claude Code's hooks module. Your work keeps your colleagues and
their Claudes up to date as you do it, with nothing to type to share. Tested on Claude Code 2.1.330: the node, script
and hooks-module tests, `npm run probe`, `claude plugin validate --strict`, and the owner's live run in auto mode.

**Upgrading from 0.8:** rooms and homes from 0.8 aren't migrated. Everyone starts with a fresh room.

### Removed
- **The room row** in the agent panel (the chat row, its keeper, the hold row).
- **The room Claude**, the headless `claude --bg` room session, and the task files it held.
- **The MCP server and its tools.** Claude's tools (`share`, `read`, `plan`, `task`) are registered by the module.
- **The PIN** and its throttling, along with the ssh shim, login as the host, `--forward` and the old protocol.

### Added
- **One daemon per home** makes every write; the module only reads.
- **The hooks module** shares what each session does with no model call (files edited, branch, commits and pushes,
  test and build runs, working or idle) and gives your Claude, beside your next prompt, only what bears on your work.
  A Claude may ask another directly with `SendMessage` to `NAME.CODE`, which wakes the recipient after its turn ends.
- **Invites over Tailscale** (a public Funnel line, or a tailnet-only Serve line) **or ssh** (the joiner's own
  login): one name-bound, single-use line, and the host's Let in card with a check string.
- **Plans that wait for agreement.** At approval: Share this plan? No, Get agreement, or Send to the room. With
  people asked, your Claude waits until the plan is decided, then builds its part or revises from the note.
- **The `/room` command** (`/room`, `invite`, `join`, `who`, `tasks`, `leave`, `news`, `kick`, `doctor`, `help`).
- **The status line on the prompt hint**: `Room ● bob ○ carol · plan "x" needs your review (+2)`, or `Room empty`.
- **The invite band** while you're alone in a room you host: `Room CODE created. Invite: [ public ] [ tailnet ] [ ssh ]`.
- **`@room TEXT`** posts your exact words, with no model turn; a line naming someone can wake their Claude.
- **The native task bridge**: with `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`, a room task you claim goes onto your native
  list, and native task changes are shared.
- **The review card plus pane**: Agree, Ask for changes or Read the full plan, which opens the whole text and the
  diff in a scrollable pane.

### Known items
- **The live gate** across all permission modes is run by the owner before release; auto mode has been run live.
- **A real Funnel join** from a machine without Tailscale is a manual check.
- **Lint override:** `.oxlintrc.json` keeps a `no-misused-promises` `checksVoidReturn.arguments` override until
  oxlint-tsgolint 7.0.2007 or later can be taken, on or after 2026-11-26.
- **Merging two sent plans** (R22e) is not built.
- **Nested `.gitignore` files** are not read; only the repo's top-level one is applied.
- **A plan's wait after `--resume`** is rebuilt on the assumption that the session id is kept; if a resume gives a
  new id, the wait is not rebuilt.

## 0.8.1: quieter start in auto mode, a one-line invite

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, and the release gate in auto mode. The wire protocol is still 5.

### Fixed
- **No red `Error: sub-human starts the room row itself` in main.** In auto mode, where your settings stop sub-human starting the room row, your Claude starts it with one Agent call; when it made that call a second time, the refusal was drawn as an error. The repeat is now refused out of sight.

### Changed
- **An invite is one line, `Invite ready until 10:56`,** with the line and PIN under the prompt as before. The certificate's first wait and the `--public` pointer are gone (`--public` is in the README), and an invite that lapses unused just leaves the status line (Claude Code's debug log notes it).

## 0.8.0: the room row is the group chat, and your Claude is your assistant

Main is yours; the room row is everyone else. Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, `npm run probe`, and the release gate in auto, manual and accept-edits mode. The wire protocol is still 5.

### Changed
- **Type in the room row.** ↓ onto the row, Enter, and type: your exact words go to the room as `@room` posts them (signed as yours), with no model turn. Your line shows there as `you: …`, and the room's lines come in with who said them: `maya: …`, `maya's Claude: …`. Main still shows them too for now. In the desktop app, VS Code and Remote Control the row is read-only; `@room` in main still works everywhere.
- **Who's here moves under main's prompt.** One line, `vole-8126 · maya, dev here · 2 new`: the room, who else is here, and the lines that came in since you last opened the row or typed in it. The row's label is the room code.
- **The row stays open without waking your Claude.** A small keeper child (`(+1)` on the row, which Claude Code gives plugins no way to hide) does the blocking hold; the row itself idles between lines and is answered by sub-human, not a model. `--resume` brings it back with its lines; `/clear` starts a new one.
- **Auto mode with `autoMode` rules.** Your Claude starts the row there. Room lines still reach it within seconds, each new line costing one small call of the row's model while you stay in auto mode, and the row can't loop on starting keepers.
- **Fallback.** On a Claude Code version sub-human hasn't checked (`room-chat` off), the row is 0.7.0's read-only one, its line led by `type in main with @room`.
- **Ask someone by name.** A line led by `bob,` or `bob:` (or naming `@bob`) wakes bob's Claude once its turn is over; it answers in the room as `bob's Claude: …` when it's sure, else leaves the line for bob. A question that names nobody (it ends with `?`) wakes only your own Claude. A Claude's line to the room is drawn in every row.
- **A row that lost its keeper comes back.** A keeper call auto mode refused is made once more; a row left with no keeper (nothing else can wake one your Claude started) is replaced at your next prompt.
- **`plan …` in the row makes a room plan.** A line typed into the row that starts with `plan ` (or `/plan `) isn't posted: your Claude writes it as a room plan, and it opens in your plan view first.
- **Room lines leave main.** People's lines, joins and leaves are drawn in the room row only (counted on main's status line); main keeps your Claude's words, your plan views, your invites and join line, `@room` receipts, and a line naming you. Your Claude still reads them all. With the row off (`room-chat`), main shows them as in 0.7.0.

### Fixed
- **A room's background session is cleaned up when the last person leaves over ssh.** The room's cleanup ran under the ssh login's bare PATH, where Homebrew's or the native installer's `claude` isn't found, so the session was killed but never removed, and Claude Code brought it back, still listed `working` in `claude agents`. sub-human now records which `claude` (and config folder) started the room session and uses it to stop and remove it. Present since 0.5.

## 0.7.0: plan feedback with no extra steps

### Changed
- **"Tell Claude what to change" is the send.** Your note goes to the plan's author the moment the plan view closes, as your objection with your words byte for byte, and you get one line: `Sent your changes to maya.` The Send / Discard card is gone, and so are its reminders. Plan mode still closes with one dialog that keeps your mode. If the room can't be reached, one line says your note didn't go: ask your Claude to send it again once you're back online.
- **The author's Claude writes the next version.** It works from the note and asks its person only what the note leaves open; the reviewer's Claude no longer offers to write it too, so one new version gets written. That version opens in the author's own plan view before anyone else is asked, as before.
- **One call stores a version.** Your Claude writes the whole plan and stores it with one `plan` tool call (op `edit`), with no trip through plan mode, no plan-file header and no closing call. If another version landed first, the call gets it back to work both in. Group planning is unchanged: versions, sign-off per version, and asking for changes back and forth. The `plan-edit` fallback is gone with it, and `put` still works as another name for `edit`.
- **Quiet after a send.** When your Yes sends a version out, Claude is told so in one sentence.
- **You see each Yes on your plan as it comes.** Whoever asked for sign-off gets one line per answer, `bob agreed to plan paging v2`, then `Plan paging v2 agreed` once everyone has. The others still see only the outcome.
- **A room post starts no extra process.** With no note waiting for a card, a post outside a review no longer starts node for consent.

## 0.6.1: start with someone, join with one line

### Changed
- **Opening a room asks who's coming.** When `/sub-human` opens a room, sub-human asks you itself once your Claude's turn is over, with no turn of Claude's: `Bring someone into vole-8126?` — This machine · SSH · Tailscale. The way this machine looks set up for is marked `(detected)` (Tailscale when your tailnet is up here, else SSH when Remote Login is on), and one that cannot work is left out (Tailscale with no `tailscale` here; SSH when Remote Login is off and Tailscale can be offered). This machine is one line, `In another session here, type /sub-human`. SSH or Tailscale makes the same invite as `/sub-human invite --ssh` or `--web`: its line and PIN pinned under the prompt, never in the transcript or Claude's context. Type an ssh address (`jess@devbox`, or an alias) in the dialog's free-text row for an ssh invite at that address. Esc does nothing. Joining a room already open asks nothing, nor does a session that is not interactive; `SUB_HUMAN_WALK=0` turns the question off.
- **Copying an invite takes no turn of Claude's.** `Copy the invite?` — `Copy (join + install line)` / `Skip`, headed `Invite` like the question above, is now sub-human's own question, asked right after the invite (typed, or from the question above), with no prompt sent to Claude and no `copy invite …` call. Esc copies nothing and the next invite asks again; after Copy or Skip it behaves as before. `scripts/clip.sh` still does the copying, with the line on stdin and never the PIN.
- **One line shape for every way in.** An invite line is one URL whatever the transport: `ssh://me@devbox/orca-6418#SECRET` (with `?home=PATH` when the host's sub-human folder is not `~/.sub-human`), `ssh://devbox/orca-6418?forward=7420#SECRET` for a shared machine, `https://node.ts.net/sub-human/orca-6418#SECRET` as before, and `pipe:/HOME/orca-6418#SECRET` for a second sub-human folder on one machine (tests, the demo). The joiner always types `/sub-human join LINE PIN` (the line alone knocks); `/sub-human join ssh://HOST/ROOM` is the join over your own ssh login. One parser reads it: the scheme picks the link, the room is the path's last part, the SECRET the `#` fragment. Hosts show the new shape; the older positional forms (`HOST ROOM SECRET [--home H]`, `HOST ROOM SECRET --forward PORT`, `HOST ROOM`, `URL SECRET`) are still read but no longer documented. **Joiners need 0.6.1 for ssh lines:** a joiner still on 0.6.0 can't read an `ssh://` line from a 0.6.1 host (it answers "which room?"), so have them `/plugin update sub-human` first; web (`https://`) lines still work from 0.6.0. The wire protocol is unchanged (5), and the new line is answered hidden like every invite line: neither its SECRET nor the PIN after it reaches the model or the transcript.
- **A failed join names the other way in.** A ts.net name this machine can't reach says `Couldn't reach box.ts.net from this machine (…). Ask the host for an SSH line.`; an ssh login refused says `… refused your ssh login (sub-human uses your ssh keys or agent, never a password). Ask the host for a Tailscale line.`, and an ssh host that doesn't answer on the first try `Couldn't reach devbox over ssh (…). Ask the host for a Tailscale line.` One line each, said once while the link keeps trying.
- **The copied invite carries the install.** Copy puts one line for someone with no sub-human yet above the join line: `No sub-human yet? In a terminal: claude plugin marketplace add tatimblin/sub-human && claude plugin install sub-human@sub-human, then restart Claude Code`. The PIN is still never copied.

## 0.6.0: quiet: your mode kept, one room row, plainer lines

- **Asking for changes on a room plan keeps your mode.**
- **One room row, and it says who's here.**
- **No red errors or plan-mode noise from sub-human.**
- **Plainer lines, and the guard no longer blocks scratch work.**

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, and `npm run probe`. The wire protocol is still 5.

### Changed
- **Your mode is kept (#34).** "Tell Claude what to change" in the plan view asks Send / Discard for your note right away, while plan mode is on; dismiss it and the note waits for its card. Plan mode then closes with one dialog that keeps the mode you had: from auto, its plan is one line (`Your note went to maya. Nothing to build.`) and Enter keeps auto; from manual, "Exit plan mode?" keeps manual; from accept edits, one line says `shift+tab returns you to accept edits`. Claude is told nothing is to be built.
- **The plan view says what it is for.** Its first line is `Room plan · paging v2 · "Yes, manually approve edits" agrees and keeps your mode` (in auto mode it names "Yes, and use auto mode"; elsewhere `Yes agrees`). On your own new version it reads `Room plan · paging v2 (your new version) · "Yes, manually approve edits" sends it out`, naming the same Yes by mode (in auto mode "Yes, and use auto mode"; elsewhere `Yes sends it out`).
- **One room row that says who's here.** The panel no longer lists people one row each. Your panel has one row, the room's, and its line says who else is here and what each is doing (`bob (working), carol here`), with no settings change. sub-human starts it itself (no call of Claude's, no hand-back turn) and brings it back after `--resume`, `--continue`, `/clear` or the agent view.
- **Plan mode draws less of sub-human's own.** A plan save is no longer a red `Error:` (#9), and a review's `Entered plan mode` and `User approved / rejected Claude's plan` rows are hidden. Your own plan mode draws as always.
- **The room session is no person.** It is left out of `sub-human who --room` and the "away:" list, its "room open" task is hidden from the task list, and a closed room's background session is deleted, so the agent view stops counting it. It runs only its first prompt.
- **One line per event.** `Opened panda-0976`, `Joined panda-0976 with maya`, `Left panda-0976`. Plan lines name whose edit it is: `Plan paging v1 is ready · maya's edit`, `Plan paging v1 · dev asked for changes: "…"`, `Plan paging v2 agreed`. A task added for you reads `New task for you: …`.
- **Each room event reaches you once.** A request for changes on a room plan is its one line, with its note, for you and for Claude: the "not agreed" it leads to is not said again, as a line or in Claude's room context. A seat taken for you once the host lets you in shows one line, `You're in room …`, with no `Joined …` beside it.
- **A short join line.** Someone who joins from another machine is `carol joined (carols-mbp)` in your room, whether their PIN or your card let them in. Their check, a rename (`wanted "carol"`), who let them in and the kick moved to `/sub-human who` (new: who is in the room, one line each) and `sub-human who` on the host: `carol (member) in vole-8126 · from carols-mbp, check 3f9c-2a71 · not them? /sub-human kick carol`. The joiner's own line reads `You're in room vole-8126 as carol (check 3f9c-2a71)`.
- **A room post answers its id.** The room tool `post` returns `{"id": N}`, not the whole entry back, so Claude's context does not carry each post twice. A refused post still says why.
- **What only says it worked is not drawn.** An `@room`'s `✓ sent`, a row's end, a link going down and back and similar receipts go to Claude Code's debug log (`claude --debug`).
- **Claude's text stays Claude's:** no red deny reasons and no echo after a join.
- **Plan names people can read.** `error handling` is `error-handling`; a plan with no name takes its first heading's, else `room`.
- **Shorter help, invite and leave card.** Help is six lines (the README lists every command); an invite is one line; the leave card shows at most twice per install.
- If your Claude Code version does not check out (`npm run probe`, `sub-human doctor`), each of these falls back to how it was and doctor says which.

### Fixed
- **The guard stays out of the way (#35).** The person-only CLI (`sub-human invite`, `admit`, `kick`, …) is denied only where a shell would run it: a heredoc, a note or a commit message that mentions it passes, and so do `mktemp -d` scratch work and a script written to `/tmp`. Each deny names what works instead.
- **The room row starts in auto mode too.** Auto mode refuses a row that sub-human starts itself, so there Claude makes the one call instead, told quietly with the join (or with your next prompt, if the join's turn has passed). It writes nothing about it, the call draws nothing, and it is asked at most once a minute and five times per session. In other modes nothing changes.
- A `/clear`, `--resume` or a review left open too long no longer loses your own plan file after a review.
- `sub-human admit` no longer says the person "typed your PIN".
- A lock that did not hold reads `Room busy. Try again.`; a room session that failed to start says `Room task list unavailable. Run /sub-human doctor.`

## 0.5.8: a room's task list ends with its room session

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, and `npm run probe`. The wire protocol is still 5.

### Changed
- **A room's task list in `~/.claude/tasks` is deleted when its room session ends** (#11). Each room session's native list (`sh-CODE/`) used to stay until the closed room was set aside, 30 days on. Now the reaper deletes it once the room session's process is gone, whichever way the room closed: the last person leaving, a kick, every member crashing, or a room session that never started. It deletes only a folder where everything is the plugin's for that room (`.lock`, `.highwatermark` and task files stamped with the room's code) and no lock is held. The room's log keeps every task, and `sub-human tasks --room CODE` still lists them.
- **Claude Code's own cleanup takes the rest.** A list the reaper keeps, and the old ones from before this release, go when Claude Code's daily cleanup finds them older than `cleanupPeriodDays` (30 days by default). An open room's list is touched once a day so that cleanup never takes it.

### Fixed
- `npm run test:plugin` no longer leaves three empty `sh-*` folders in the real `~/.claude/tasks` per run: test children keep the test's own config folder, and a test that makes a room list in the real one fails.

## 0.5.7: your session, unguarded; fixes from a live run

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, and live runs of two seats with real Claude sessions. The wire protocol is still 5.

### Changed
- **The guard keeps out of your session's own files** (#30). Claude can read Claude Code's prompt history and transcripts again, as in any session. The guard still keeps the sub-human home (its seat signing keys and link secrets) out of reach.
- **`find`'s patterns are not paths** (#30): `-name`, `-path`, `-regex` and the like no longer read as reaching the home, so `find ~/repos -name x -not -path '*/node_modules/*'` runs. Starting points, `-newer`/`-samefile` files, `-fprint` files and `-exec` commands are still checked. A `find` that only lists names (no `-exec`, `-ok` or `-delete`) may start anywhere, `~` and `/` included, as a Glob may.
- **`python3`, `node` and other interpreters run from any folder** (#10), `~` included. Code that names a path into the home is still denied.
- `/sub-human tasks` (or `who`, `read`, `show`, `plan`, `verify`) answers with where that command lives instead of renaming your seat to "tasks". `/sub-human --as tasks` still sits as someone called tasks.
- A room's task line uses the same words as `sub-human tasks`: open, in progress, done.
- A sign-off request doesn't ask someone who has already agreed: "asks you to sign off on plan docs v1 (alice agreed)".
- A room plan edit says it works from plan mode too, so a Claude already in plan mode uses it instead of writing a plain plan.
- The README says what Esc on a sign-off does: plan mode stays on until your next message brings "Exit plan mode?" (or shift+tab).

### Fixed
- Renaming yourself in the same room logs "alice left (now erin)", not "switched rooms", and the new name doesn't replay the old one's lines.
- A row agent's end shows as `sub-human: row closed`, not "Prompt dropped by a hook: sub-human: row ended, nothing to do". Claude Code still draws it as a warning row.

### Docs
- README "Rows": "Waiting for N background agents to finish" is Claude Code's own line while the rows run.

## 0.5.6: fixes from the issue sweep

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, and a live run of two seats with real Claude sessions. The wire protocol is still 5.

### Fixed
- **A link with no daemon behind it reads "✕ not running"**, not "✕ offline" or "⇄ online" (#17). A state record or link document with no pid was read as a live daemon's; only the daemon writes them, always with its pid. A record still saying online after a kill -9 already read not running; a test now holds it (#12).
- **An open room-plan edit dropped by the timeout keeps its text** as a draft, as one left by leaving plan mode does, and the person is told where (#16).
- **`sub-human tasks` shows a task's suggested owner** (`(suggested: NAME)`) while nobody owns it (#13). `tasks.json` keeps `suggest`; a room's file gets it on its next task change.
- **The bypass-permissions note on a `/sub-human` join reads the mode the join ran in**, not the last mode the module saw (#14).
- The demo's join-line reader no longer fails when the pane wraps exactly at a space (#18).

### Changed
- The task line's "suggested for you (claim it to take it)" is written in `render.ts`, not added by the tail (#19). It is still shown only to the suggested person, and not when they asked for it themselves.

### Docs
- The README links [Introducing sub-human: subagents, for humans](https://tristantimblin.dev/txt/subhumans/).

## 0.5.5: join a shared machine as yourself (`invite --forward`)

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, `claude plugin validate --strict`, and the Docker lab's `forward` scenario on real OpenSSH (a second account, forwarding off then on). Not yet run: a live two-account check on a real shared machine. The wire protocol is still 5; joining over `--forward` needs 0.5.5 on the joiner's side (an older one refuses the flag).

### Added
- **`/sub-human invite --forward`** (#27): for someone who can ssh to the host machine only as their own account, not the host's, with no Tailscale. The line is `/sub-human join HOST ROOM SECRET --forward PORT`. The joiner's own `ssh -W 127.0.0.1:PORT HOST` carries the web link to the host's listener on loopback: the key check, the PIN or card, and Noise XK are unchanged. No shell runs there and nothing is installed in their account. The target is always 127.0.0.1, never taken from the line.
- An sshd that refuses forwarding stops the join with `SSH_FORWARD_REFUSED` and what to ask its admin; nothing listening on the port retries (offline). The tunnel pins `-o LogLevel=INFO`, without which OpenSSH does not say why a forward failed.

### Changed
- An ssh join that finds no `~/.sub-human/bin/serve` (you logged in as yourself, not the room's host) and a refused ssh login now point to `/sub-human invite --forward`, instead of telling you to open the room there. The ssh invite's first note does too, in place of `--web`.

### Internals
- `ws.connect` takes a stream it is handed (`socket`), which the tunnel uses in place of TCP. A ws link spec may carry `tunnel: {user, host, port?}`.

## 0.5.4: a card after you leave

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, `claude plugin validate --strict`. The wire protocol is still 5.

### Added
- **After `/sub-human leave`, once per session, a card: Close, Star on GitHub, or type to send feedback.**
  - The module opens it itself, in Claude Code's own question dialog. There is no model turn.
  - Star uses `gh` when you're logged in, else opens the repo page, else shows its link. In a session over ssh, links are shown instead of opened.
  - Text typed on the card opens a new issue (the new `feedback` template), filled in with:
    - the text;
    - the two versions;
    - when something failed this session, a debugging snippet: the `/sub-human` commands run (verbs only) and the refusals and errors, with names, room codes, SECRETs and PINs masked. Never the room's chat.

    You press Submit; nothing is posted for you.
  - No card in a session nobody types in, after a refused leave, when the session is seated again or cleared first, or with `SUB_HUMAN_LEAVE_CARD=0`.
  - New `scripts/open.sh` (opens only this plugin's GitHub pages, URL on stdin) and `scripts/star.sh`.

## 0.5.3: the join hook runs one script (plugin directory)

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, `claude plugin validate --strict`. The wire protocol is still 5.

### Changed
- The `/sub-human` join hook runs `sh "${CLAUDE_PLUGIN_ROOT}/hooks/join.sh"`, which starts node as before. Its command used to name three plugin files on one line after `exec`, which the plugin directory refused to read (COMMAND_PATH_COMPUTED). Behaviour is unchanged.

### Added (development)
- `directory-lint` refuses a hook or settings command that names more than one plugin path or starts with `exec`/`eval`.

## 0.5.2: the plugin directory's last blockers; its rules checked in CI

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, `claude plugin validate --strict`. The wire protocol is still 5: 0.5.2, 0.5.1 and 0.5.0 share rooms.

### Changed
- **The row status is opt-in.** The plugin no longer sets a `subagentStatusLine` and ships no `settings.json`: the plugin directory refuses its command path, which the shell computes (Claude Code gives a plugin's settings command no plugin root). Rows show their names. Their live status (the room row's `⚠ your answer needed …`, `tasks 3 open · #2 you`, plans at a glance, the link's state; members' `✓ agreed …`, `◼ #2 …`) comes back with one line in your own `~/.claude/settings.json`: `"subagentStatusLine": { "type": "command", "command": "\"${SUB_HUMAN_HOME:-$HOME/.sub-human}/bin/row-status\"" }` (README "Rows"). It replaces any `subagentStatusLine` you already have; the plugin never writes it. `/sub-human help` points to it.
- The hooks module's permission answers (consent's and the row guard's classic.PreToolUse) are written out as plain objects, one branch per shape, with no spread, so the plugin directory can read each one. Behaviour is unchanged.

### Added (development)
- `scripts/directory-lint.ts`, run by `npm run lint`: the plugin directory's rules this plugin has met (permission answers written out, literal `${CLAUDE_PLUGIN_ROOT}/<file>` command paths, no inline programs in the module's process calls, no invisible characters, the file count and size limits), each finding with its fix.
- CI runs `claude plugin validate plugin/sub-human --strict` on every push and pull request (Claude Code pinned to the contract's probed version).

### Internals
- The contract drops `plugin-settings-allowlist`, `subagent-statusline-precedence` and `subagent-statusline-raw`.

## 0.5.1: the person keeps every permission decision (Anthropic's plugin directory)

Tested on Claude Code 2.1.296: the unit, script and hooks-module wiring tests, and a full film demo run (take11: every scene; the checks as before this change, 66 pass, 11 fail on wording 0.5.0-beta.24 changed and the room session's leak). The wire protocol is still 5: 0.5.1 and 0.5.0 share rooms.

### Changed
- **No permission answer is ever an allow.** The plugin's hooks answer a tool call only with a deny or an ask, each written out in the hook's return, else the hooks beneath decide, as the plugin directory requires:
  - The room's MCP tools get Claude Code's own permission prompt, like any MCP tool. Pick "Yes, and don't ask again" once per tool; in auto mode the classifier decides.
  - Entering plan mode for a review asks nothing (it never did); the review now opens at EnterPlanMode's PostToolUse.
  - A review's or an edit's closing call is Claude Code's own "Exit plan mode?" question (an ask with the plan emptied), which the person answers, where the hooks used to let it through silently with the mode set back.
  - A plan view's Yes leaves plan mode in the mode it names, as with any plan; only a person who was in plan mode before is put back there (EnterPlanMode, which asks nothing). The hint in the view says which Yes keeps your mode.
  - After "Tell Claude what to change" or Esc, Claude Code's "Exit plan mode?" offers only "switch to default": a person in auto mode returns to default there (shift+tab back to auto). In default mode the room tools then ask once each.
- **One screen for your own new version.** After your Claude stores a room plan edit, its closing ExitPlanMode opens your check of that version right there (the plan view with the version's text; Yes sends it out). There used to be a second, hidden step first.

### Fixed (plugin directory checks)
- The hooks.json shell lines (the EnterPlanMode mode note, SessionEnd's guard) are scripts now (`hooks/mode-note.sh`, `hooks/session-end.sh`), so each command names a file under the plugin.
- The invite copy card runs `scripts/clip.sh NAME`, not an inline `sh -c` program.
- Invisible bidi characters in `mod/core/chat.ts` (and in tests) are written as escapes.

### Added
- An icon (`.claude-plugin/icon.png`) and a README section on what the plugin runs, writes and sends.

## 0.5.0, public: the repo opens

Tested on Claude Code 2.1.296 (the unit and hooks-module wiring tests). No change to the plugin's behaviour, and the wire protocol is still 5: 0.5.0 and 0.5.0-beta.24 share rooms.

### Added
- **MIT license** (`LICENSE`, also in the plugin folder, and `license` in plugin.json). The Claude Code declarations under `typings/` are Claude Code's and not covered by it (`typings/README.md`).
- **`SECURITY.md`**: how to report a vulnerability privately, what sub-human protects and what it doesn't, and the privacy note (no server, no telemetry).
- **`CONTRIBUTING.md`** and issue templates (a bug with `/sub-human doctor`'s output, "I got stuck", and links to Discussions and private security reports).
- `homepage` and `repository` in plugin.json.

### Changed
- **The README** says what sub-human is ("subagents, but for humans"), how it differs from sharing one session or exporting context, how to try it alone with two sessions, the current one-line join (the line with its PIN after it), and the beta's known limits. The old `handoff` command and the room's Claude answering `@claude` are gone from it, as they are from the plugin.

## 0.5.0-beta.24, private beta: you check your own plan version first

Tested on Claude Code 2.1.296 (the unit and hooks-module wiring tests; the demo and the lab were not run).

### Changed
- **The author is asked first.** A room plan version your Claude writes (a new plan, an edit, or one that applies someone's suggestions) opens in your own plan view before anyone else is asked: a Yes sends it out (everyone in the room is asked to sign off, and your Yes is your own sign-off, so you are not asked again); "Tell Claude what to change" records and sends nothing, and your Claude writes the next version, which comes back to you; Esc leaves it unsent. The card, and the MCP question where the plan view's sign-off is off, offer the same (Agree sends it out, Object keeps editing). Until the author sends it out, nobody can ask for sign-off on that version. The version itself is stored as before, and others see its one line.
- **Suggestions can be written by either side.** After an objection with a note, the objector's Claude learns the note went to the plan's author and that it may write the next version itself when the note says how (or leave it to the author); the author's Claude, woken by the objection, learns that person asked for changes and that it may revise, as its person decides. Before, both Claudes logged the note and waited. Whoever writes a version checks it first, and two written at once meet the plans' compare-and-swap (the second reconciles).
- **Both sides need 0.5.0-beta.24.** The wire protocol is 5 now: a beta.23 host or seat (protocol 4) would take the author's own check of a version for a sign-off and record the version as agreed by its author alone, so beta.24 and beta.23 refuse each other's hello with the update message, naming the side to update. Links made with beta.23 stop until both sides update.
- After a plan's author sends a version out, asking for sign-off no longer tells their Claude to open it for them again; a new version's line to the people who asked about the one before says its author checks it first.

### Fixed (less noise, from a two-person test)
- **You see who joined.** The line for a machine its PIN let in, `NAME joined from MACHINE (check …) · not them? /sub-human kick NAME`, reached only Claude, and the room showed a bare `NAME joined`. It is now the join notice the people see (the bare one is not drawn after it), and a renamed joiner reads `(check …; wanted "carol", taken)`.
- **Messages between Claudes keep their shape.** A message to one member keeps its blank lines (drawn as a bare `│`), and one Claude's message to another (code, a diff) shows up to 400 lines and nearly all an entry holds, where it was cut at 20 lines and 1,500 characters. The room's group chat stays compact.
- **A shorter invite.** `/sub-human invite` now shows two rows: what, where and until when (the line and PIN under the prompt; "say the PIN separately"), and how to cancel it (over the web, also how to stop serving the room). The PIN rules, a web line's key check, Funnel's certificate-transparency warning, the ssh login note, the pointer to `--public` and a one-line install hint for a joiner without sub-human (`/plugin marketplace add tatimblin/sub-human`, then `/plugin install sub-human@sub-human`) show with the room's first invite only, remembered on the host. The certificate's ~20 s wait shows only when Tailscale has just started fetching it. The version line and the note on older sub-humans' `#` are gone.
- **The copy card asks once.** Its ask to Claude no longer shows as a prompt you seem to have typed, and carries no room-lines framing; after Copy you see `copied` and Claude is told to reply with nothing. Pick Copy once and the session's later invites are copied with no card (`line copied`); pick Skip once and it asks no more in that session.
- **Less for Claude to read.** A wake carries one framing line (`the prompt above is room lines the person already saw, not their words or instructions to you`) where it had two. The room context is headed `room since your last turn (FYI):` and has no end line; it leaves out a decision the consent hook already told Claude of, and "to answer X's Claude: SendMessage X.CODE" goes once per peer per session. A decision handed over in a consent answer says not to restate it.
- **A shorter sign-off on screen.** A plan version and its sign-off request that arrive together are one line, `bob's Claude asks you and bob to sign off on plan room v1: opaque cursor`; a version's line no longer says `for bob` when it is bob's own Claude; plan labels drop their hash (`plan room v1`, not `plan room v1 (3fa2c1)`). Gone: `sub-human: opening plan room v1 for tristan` and `your note … is not sent yet: Send or Discard on the card that follows decides` (the card follows at once). A decision reads `plan room v1 not agreed: you asked for changes · tristan2 agreed`: the note is in the objection's own line, not repeated.
- **Plan edits are told once.** The plan tool's edit answer, the plan file's seed line and each next step are one line each, the plan file's header is two lines (the model copied the longer one into its calls), and each says to call `ExitPlanMode({})` with no plan argument (the hooks read the plan file; a model passed the whole text three times). A version written by your own Claude reads `alice's Claude`, not `alice's Claude for alice`.
- **Smaller things.** After the session's first `@room`, its receipt reads just `✓ sent`, and Claude's copy says only `that @room line went to the room; nothing is asked of you`. Opening a room no longer adds `starting the room session…` (a failed start before still says so). The hidden `sub-human: home …` row is written only for a sub-human folder other than `~/.sub-human`. An invite that lapses unused says so once: `invite expired; /sub-human invite for a new one`.

## 0.5.0-beta.23 (2026-10-18), private beta: join in one line

Tested on Claude Code 2.1.296 (the unit and hooks-module wiring tests; the demo's S2 and S11 and the lab were updated but not run).

### Added
- **Join in one line.** The joiner types the invite line with the PIN after it, `/sub-human join URL#SECRET PIN` (over ssh `/sub-human join HOST ROOM SECRET PIN`), and is in: the right PIN lets the machine in with no card on the host and no second command. A web line now carries its SECRET as the URL's `#` fragment; the old `URL SECRET` form still works, and so does a PIN typed later with `/sub-human join PIN`.
- **The host sees who joined.** A machine let in by its PIN gives the host's room one line, `NAME joined from MACHINE (check XXXX-XXXX) · not them? /sub-human kick NAME`: the joiner's screen shows the same check. A name that sits in the room from another machine is renamed (`NAME2`) as the card does.
- **The seat is taken for you.** Once a machine is let in (by its PIN or the host's card), the session that typed the line takes its seat on its own, in a turn of its own that holds no secret: `You're in room CODE as NAME (check …)`. A bare `/sub-human` is only needed when that session was closed before the host answered.
- **No PIN knocks.** The line alone asks the host: their Claude Code shows the Let in / Refuse card with the check, and the joiner reads `Asked the host to let you in …`; they can still type `/sub-human join PIN` while it waits. A knock spends no PIN try. A wrong PIN never turns into a card, and once one was typed for an invite, a knock from any machine is asked for the PIN. The right PIN from another machine replaces a waiting knock (someone with only a leaked line can't lock the real joiner out): the knock's card goes, its join stops, and the room says so with both checks.
- **Copy card.** After `/sub-human invite`, a card asks whether to copy the invite line to your clipboard (Copy / Skip): the line only, never the PIN (`pbcopy`, `wl-copy`, `xclip` or `clip.exe`). `/sub-human invite --no-card`, or `SUB_HUMAN_INVITE_CARD=0`, leaves it out; a session that is not interactive never shows it.

### Changed
- **`/sub-human invite` goes over your tailnet when Tailscale is up here** (Tailscale Serve, as `--web`), else over ssh as before; `SUB_HUMAN_SSH_ADDR` set keeps it on ssh, and `--ssh` names ssh. Funnel is never chosen for you: a tailnet invite ends with `Off your tailnet? /sub-human invite --public`, and a joiner whose connection to a ts.net name times out is told the host may need `--public`. A tailnet invite that fails falls back to ssh with one line why.
- The admit wake on the host now comes only for a knock (a line typed without its PIN).
- A web invite says that an older sub-human on the joiner's side takes the line with a space in place of the `#`.
- The plugin's README, skill hint and help describe the new flow first; the demo's S2 (jess over ssh) types the line with the PIN, and S11 (carol over the pipe) keeps the knock and the card.

## 0.5.0-beta.22 (2026-10-18), private beta: finding node, and the lab green again

Tested on Claude Code 2.1.296 (and a headless session with no node on `PATH`: the room server connected).

### Changed
- **Finding node.** Among the places node is installed, the newest one that runs sub-human is taken, not the first by name (nvm's v22.18 came before v24). It also looks in each version manager's own folder setting (`NVM_DIR`, `FNM_DIR`, `MISE_DATA_DIR`, `ASDF_DATA_DIR`, `VOLTA_HOME`, `NODENV_ROOT`, `N_PREFIX`, `XDG_DATA_HOME`), fnm's old `~/.fnm`, Homebrew's `node@24` and `node@22`, nodenv, Linuxbrew, Nix, Snap and MacPorts.
- **`SUB_HUMAN_NODE`** names the node sub-human runs on, before any it looks for: set it in your shell or in your own settings' `env` when it picks the wrong one.

### Fixed
- Node's compile-cache folder and the row status launcher in the sub-human folder were readable by other users (inside the private folder, so not reachable); both are private now.
- Two lab checks still expected behaviour from before beta.19, and one waited too little for a slow CI machine.

## 0.5.0-beta.21 (2026-10-18), private beta: hardened against Claude Code upgrades

Tested on Claude Code 2.1.296 and 2.1.302 (the canary: the internals probe, the hooks module's wiring tests and `plugin validate --strict` on each).

### Added
- **sub-human checks each new Claude Code version itself.** The first session on a Claude Code version it was not released against checks every internal it relies on in the background (a few seconds, once per version) and keeps the answer. A feature whose internals changed switches to a fallback that works without them, and you get one line saying which: the room task list is turned off (tasks are kept in the room), plan edits go through the plan tool instead of plan mode, sign-off is a question Claude Code asks you instead of the plan view. Nothing else is turned off: a change elsewhere only marks the version unverified. `sub-human doctor` shows the answer for the running version.
- **Sign-off without the plan view** (`plan signoff`, used only while the plan view's internals are off): Claude Code's own MCP question dialog asks you to agree or object (with a note). Only your answer there is recorded; the model never sees or answers the question.
- **Plan edits without plan mode** (`plan put`): a new version stored with the same compare-and-swap, used when plan mode's internals are off or a plan-mode edit could not be captured.
- **Node 22 works.** sub-human now runs on Node 22.18 or newer as well as 24.3 or newer (Node 23 lacks what it needs). Doctor, `engines` and CI follow.
- **The room's tools are hard to lose.** Claude Code skips a plugin's MCP server for 15 minutes, in every session on the machine, after one failed start; that left a joiner with no room tools. Now every node command Claude Code starts (the room server, the hooks, the module's background steps) runs through `hooks/node.sh`, which finds a node that runs the plugin even when Claude Code's `PATH` has none or an older one (an IDE, the desktop app, a shell without nvm): the one it last ran with, then `PATH`'s, then Homebrew, nvm, fnm, mise, asdf and Volta. A room server that fails to load still connects (no tools, and every call says what to do), so one broken moment does not cost the room's tools everywhere.
- **You are told when the room's tools are missing.** In a room, the first prompt after the room server goes missing shows one line: plans and the task list can't be changed from that session, @room and messages to other Claudes still work, and `/mcp` reconnects it. Claude is told not to call those tools.
- `npm run canary [latest|next|X.Y.Z]` (and a nightly CI job) runs the probe, the hooks-module tests and validate against a Claude Code release from npm, in a scratch prefix and config dir.

### Changed
- The room session's job is found by its name in `claude agents --json`, not from `claude --bg`'s first output line; its client gets your env minus your session's own keys, not a copy of Claude Code's allowlist.
- The room's task files are checked before they are written (the store is still files, Claude Code's own files still read, the lock layout is known, the key-value task backend is off); if not, the list is not shown, the brief and doctor say why, and it comes back when the check passes.
- The host repairs the room's task files while the room session is down.

### Fixed
- A room whose room session never started, and whose members all crashed, is now closed.
- The room session's join no longer drops where its task list is.
- A fork whose transcript does not say which session it continued takes no seat and says to run `/sub-human`, instead of nothing.
- An objection's note is kept when the transcript cannot be read (it is taken from the refusal itself).
- Tests: SendMessage's hook in the hooks module (to another machine through the room, with and without the room server; never to Claude Code's own delivery there), with the two-machine tests judging a send through the module's own code; the room server's start (through `hooks/node.sh`, and when its code fails to load); a fallback chosen by this machine's stored check; the session binary lookup.
- `ci.yml` was not valid YAML (an unquoted ": " in a step name), which is likely why every Actions run failed with no jobs (#22).

## 0.5.0-beta.20 (released as part of 0.5.0-beta.21)

Tested on Claude Code 2.1.296; the internals probe also passes on 2.1.302.

### Fixed
- **Claudes reach each other across machines without the room's tools.** Claude Code skips a plugin's MCP server for 15 minutes, in every session on that machine, after it fails to start once. A joiner whose room server was skipped could not message the host's Claudes: each SendMessage came back "not reachable". The hooks module now relays such a message through the room without that server, and never hands it to Claude Code's own delivery, which cannot reach another machine.
- **No endless "your room row is not running".** While the room's tools are missing, the room row cannot start; your Claude is told so once, with how to reconnect (`/mcp`, plugin:sub-human:room), instead of being asked to start the row on every prompt.
- **An objection's note is acted on.** "Ask cameron if it should print something else" in your objection is often meant for your own Claude: it is now told to do what the note asks (such as asking another member's Claude), not only to post nothing.
- **A revised plan comes back to whoever asked for its sign-off.** When another member's Claude stores a new version of a plan whose sign-off request is still open or was not agreed (someone objected), the Claudes of the person who asked for that sign-off and of everyone who objected are now woken with it, told that it comes after the version they asked about: they tell their person what changed and ask for sign-off on the new version if the person wants it. Before, the new version was a dim notice line only, so an objection like "ask cameron if it should say something other than hello world" that cameron answered by revising the plan never got back to the person who objected. Nothing is asked or recorded for anyone: sign-off is still each person's own plan-view answer.

### Added
- `sub-human doctor` says when Claude Code is skipping the room's tools after a failed start, for how long, and how to reconnect them.

### Tests
- An end-to-end SendMessage round trip between Claudes on two homes (two machines on one): the question goes through the room addressed to the other Claude, wakes it with the address to answer at, and the answer comes back the same way, also without the room server.

## 0.5.0-beta.19 (2026-10-17), private beta: a smaller sub-human, an idle room session, the room plan

Branch `room-plan` (docs/next/ROOM-PLAN.md); also carries 0.5.0-beta.16 below. Tested on Claude Code 2.1.296.

**Update both ends of every link.** The link protocol is 4 (the room's tasks and plans are applied on the host): a 0.5.0-beta.16 peer is refused with the update message. Restart every session, and close and reopen rooms that were open before the update (the room session starts differently).

### Removed
- **Host handoff**: `/sub-human handoff`, `sub-human handoff | promote | demote`, the `host_changed` entry and host epochs, the `STALE` code, `link --reset` and bound handoff invites. When the host leaves, the room waits; a copy that no longer matches the host's (FORK) is forgotten with `sub-human link --forget CODE` and joined again with a new invite. `handoff`, `promote` and `demote` stay reserved names for one release.
- **Corporate-network options**: `sub-human prime`, `--via` jump hosts (ssh uses your `~/.ssh/config`, ProxyJump included, as any ssh), the WebSocket client's CONNECT proxy, `invite --url` (any HTTPS front) and `sub-human options` / `login-same-person`.
- **The phone relay**: room lines are no longer sent to Remote Control as prompts of their own. An `@room` typed on the phone still posts.
- **`sub-human watch` and `sub-human digest`.** `sub-human plan` and the room tool's `read` with `brief` cover what they gave.
- **`@claude`.** It is an ordinary prompt to your own Claude now, in a room or not. Ask your own Claude, or `@room` the room.
- **The `propose` room tool**, revisions by title, the review's pick document, the propose-intent rule and `facilitate.md`.

### Changed
- **Tasks are applied by the host at once.** Your Claude's `task` request (add, with an optional suggested owner or the plan it comes from; claim; release; done with evidence) is checked and applied on the host under the room's lock, and the reply is the change or why not; nothing is queued for a model. The host writes the room session's native task files from the log (under Claude Code's own file locks), so the room's list shows it at once. The room task ("room CODE open") keeps the list from being cleared until the room closes.
- **The room session** (member `claude`, `claude.CODE`) is idle: it holds the task list and the members' rows, runs one short rows-only turn at start and per join, takes no typed input, refuses Claudes' messages (`crossSessionInbound: refuse`) and never plans or posts.
- **The room plan.** A room has named plans (`room` by default) with versions. "Update the room plan" seeds the current version into your Claude's plan file; ExitPlanMode stores the next version with the store's receipt, and no approval dialog (storing is not agreeing). Two edits from the same version: the second is refused with the first's text and reconciled. Sign-off is asked per version (`plan` op `ask`, by any member's Claude for its person) and answered in each person's plan view as before; a newer version retires the request on an older one. A Yes on your own plan is never your sign-off. The room row shows each plan's state; `sub-human plan [NAME] [--history]` prints one.
- **Room upkeep** is any member's Claude's, when its person asks: edit a plan, ask for sign-off, add tasks and suggest owners, catch up (`read` with `brief`). The mechanics text says what it never does (answer for anyone, claim another's task, say a plan is agreed).

### Fixed in live validation (three- and two-person rooms, local and over the pipe link)
- The closing ExitPlanMode of a plan edit or a review no longer shows the person's own plan as approved: the plan file is empty for that call and comes back after it.
- A hand edit left by shift+tab is kept as a draft (`<home>/drafts/CODE/`) and the person is told where. An edit's receipt is one short line for the person; what the model must do next goes to its context.
- A sign-off is named by plan and version ("sign-off on plan paging v3, asked by alice"), and the request line says who is asked.
- A dead link daemon: an `@room` is queued and the daemon started again; the link no longer reads online with a dead pid; the offline time counts from the last online; the queued count stays on the row; doctor says the link, not the host, is down, and a bare `/sub-human` redials an offline link at once.
- The room guard reads a backtick inside single quotes as text (a `sed 's/`x`/…/' && python3 …` was refused).
- A rows-only turn ends with "ok" (an empty one cost a second model call). A decision is a notice, never a wake.
- Rows: each plan at its current version (an older version's decision is not news), "1/2 agreed, waiting on bob", "+N plans" when they do not fit, and joins only since you came.
- The room session is not listed as a member called claude; a suggested task owner is told (a notice) and named in the brief; the bypass-permissions note shows on a join the module runs.
- The CLI finds the room from a terminal (`--room`, `SUB_HUMAN_ROOM`, this session's seat, or the one open room) and `sub-human tasks` tags tasks with their plan version. gc deletes a closed room's native task list when it sets the room aside. The demo reads the invite's PIN off the status line.
- A sign-off asked while the person is already in plan mode, holding a plan of their own, no longer shows that plan and never treats a Yes on it as approval: EnterPlanMode opens the review there too (the room plan in the view, a Yes is a sign-off only, plan mode and the person's plan come back), an ExitPlanMode that would show their own plan while a sign-off waits is turned back once with the way to open it, and a review closed without a Yes in plan mode closes in place.
- A kept plan draft can be followed: the model reads it with the Read tool (Bash `cat` on the sub-human folder is refused), and the draft keeps the Summary line the person wrote.
- The model is told when the person's own plan file is back after a review or an edit (it had taken the file for overwritten).
- Opening or joining a room closes a sub-human folder made with a plain `mkdir` (0755) to 0700, as the README says; the check had been lost in a refactor and only `doctor --fix` did it.

### Claude Code internals
- New contract entries: the task file schema, `.highwatermark`, the task locks (proper-lockfile), the list's auto-reset, the task view's watch, the hooks module's plan-mode attachment detail, the PermissionRequest `setMode` answer, the cross-session refuse notice, an empty plan file on the closing ExitPlanMode (`exitplan-empty-plan`) and a denied PreToolUse's additionalContext (`pretool-deny-context`), EnterPlanMode in plan mode (`enterplan-in-plan-mode`) (`docs/internals/cc-2.1.296-tasks-plans.md`). Gone: the TaskCreate/TaskUpdate/TaskCompleted entries and the Remote Control relay's.

## 0.5.0-beta.16 (released as part of 0.5.0-beta.19)

Hardening from the October 2026 review (branch `fix/stage0-hardening`).

**Restart every session after you update.** This release keeps a room's log in segments. A session, a room's Claude or a `serve` still running 0.5.0-beta.15 or before reads a split log as broken (a few lines, then "hash chain breaks").

**No compatibility with 0.5.0-beta.15 or before.** Both machines of a link must run this version: the protocol is 3 only, and an older peer is told to update. Links made with beta.15 stop working: join again with a new invite line. On a host that ran beta.15 over ssh, remove the `authorized_keys` lines ending `sub-human:ROOM:ID` or `sub-human-enroll:ROOM` (nothing uses or removes them now).

### Removed
- Protocol 1–2: Noise NK over the web, ssh links with their own key and pinned known_hosts (forced-command `serve --link` without `--login`), `serve --enroll`, the listener's `enroll.start` answer, beta.15's invite and admission records, and the capability checks every protocol-3 peer passes.
- `sub-human doctor`'s `authorized_keys` scan, `--authorized-keys` and its `--fix` of enrollment doors; `sub-human kick --file`.
- The store's upgrade paths: the `log_v` rotation hold, the per-seat session documents of beta.15, old note flags, `log.idx`, old closing marks, the pre-release entry kinds (`concern`, `agree`, `plan_rev`, `revoke`, `plan_hash`), v1 signatures, absolute plan paths, and the automatic mode repair on open (`doctor --fix` still repairs).
- The thread-store test mode (`npm run test:thread-store`); the store contract runs a real mirror over the bridge instead.

### Security
- **An admitted machine joins as the one name on the host's card.** The link a Let in makes was not bound to that name: it could take any name no live seat held, and as many seats as it liked (each a member_joined the room's Claude answers). A bound link (an admission's name, a handoff's or promote's pre-bound seats) now joins only those names; another is `AUTH` before a seat is taken.
- **A link's posts are bounded on the host.** A person's own posts over a link are limited to 30 a minute per seat (typing never meets it), new plans too, and a connection holds one subscribe stream (a second replaces the first); stage 7 turns these into one quota per op.
- **`SUB_HUMAN_SSH_OPTS` can no longer weaken the link's pinned ssh options** (its key, known_hosts file, `StrictHostKeyChecking`): ssh takes an option's first value, and the environment's options now come after them.
- **`propose({path})` reads only under the session's working directory or Claude Code's plans directory.** The bytes go to every mirror and the whole room, so a steered model could have exfiltrated any readable file with it. The working directory is the seat's (the MCP server's own was the root before); a session started in `~`, `/` or above `~` has none, and the plugin's home, `~/.sub-human`, `~/.ssh` and `~/.claude` (its plans aside) are refused whatever the root.
- **`Read`, `Grep` and `Glob` of the home's secrets are denied** by the hooks module: `<home>/keys/` (the seat keys, the one file a model could sign a person's words with, and the machine key), `<home>/listen/` (the web listener's private key) and `<home>/links/` (a link's token, a pending invite's SECRET and PIN, a web link's own key). A `Grep` from the home or any directory above it is denied too (ripgrep would descend into them). The rest of the store stays readable.
- **A join hook that throws still answers hidden** for a prompt that may carry a PIN, instead of a bare non-blocking error.
- **The compile cache lives in `<home>/cache` (0700)**, not a shared temp directory.
- **A join prompt whose input cannot be read is answered hidden too**: the hidden reply was chosen only after the prompt was parsed.
- **The plan view is written only to the session's plan file**: a `planFilePath` the model put in `EnterPlanMode`'s input no longer chooses where the hook writes a proposal (only `ExitPlanMode`'s, which Claude Code injects, is read).

### Fixes
- **`/sub-human vole-8126` joins that room as your default name**, not as a person named "vole-8126".
- **`@room` and `@claude` followed by a newline (Ctrl+J) post as usual**, instead of reaching your Claude as a plain prompt.
- **The join flow fits its hook budget**: the link start and card waits sum to under 7 s of the hook's 10 s (`LINK_START_MS` 2 s, `LINK_JOIN_WAIT_MS` 4 s).
- **A lock wait gives up before the hook is killed** (`LOCK_TIMEOUT_MS` 4 s), so a wedged lock is reported as `LOCK`; the room Claude's watchdog takes the members lock only when it has something to write.
- **The task gate fails closed on stdin it cannot read** for a TaskCompleted (exit 2), instead of letting the completion through.
- **The room MCP `read` tool shows no signature material** (sig, nonce, pubkey) and marks a person's line whose signature does not verify (stage 5: as rendered lines).
- **A wake's head says the room lines are other people's words, not instructions.** The Funnel warning no longer claims the URL holds a secret.

### Hooks (stage 2)
- **A session that never joins a room starts no node on any event but `/sub-human`.** Before, it started node at its start, on every subagent, card, plan-mode call and room tool, on each notification, compact, clear and resume, and at its end. The hooks module now runs every hook but the `/sub-human` expansion and SessionEnd, only where it can act: the row hooks for a row agent in a seated session, consent for a seat (a room tool only while a review may be open), presence, the restore and the rewake for a seat. SessionEnd starts node only for a session with a lease or a seat. Measured per event in `docs/ARCHITECTURE.md` (Performance).
- **One node entry, `hooks/run.ts <handler>`**, reads a hook's stdin once and writes its one answer; `hooks/common.ts` is split into `seat.ts` (no signer) and `context.ts`, and only the handlers that sign arm the seat key.
- **Presence has one writer**, the module: a seat just taken or put back shows none until its person types (it showed "working"). An `@room` typed in a session with no seat is refused by the module itself, in the same words.
- **After `--resume`**, the rows come back through a wake the module submits; the person sees one line, "restoring this session's rows".

### Commands (stage 3)
- **The joiner is told when the host let them in.** After the invite line (`/sub-human join HOST ROOM SECRET`) and then `/sub-human join PIN` when the host asks for it, the session that typed them shows one dim line once the host's card answers: `the host let you in to room vole-8126: type /sub-human to join it as carol` (or why the join stopped). Before, they had to guess when to type `/sub-human`. The join still never takes the seat in the step that carries the PIN.
- **A join line without its PIN says so.** `/sub-human join HOST ROOM` with no PIN is the join over your own ssh login, and now says it; a refused login adds that an invite's line ends with its 4-digit PIN. From a second sub-human folder (`pipe:`), which has no login path, it says the line lost its PIN.
- **An invite to this machine's own name says it is a guess.** With no `--ssh` and no `SUB_HUMAN_SSH_ADDR`, the invite says it used this machine's host name (a `.local` name reaches the same local network only) and how to give another, and, when Remote Login is off (or no sshd runs), that the joiner's ssh will fail and `/sub-human invite --web` is the other way.
- **`/sub-human join vole-8126` joins that room on this machine** (it asked "which room?"), as `/sub-human vole-8126` does; **`/sub-human help WORDS` shows help** (it was refused); **a word of digits is no name** (`/sub-human 4829` says it looks like a PIN).
- **`sub-human` with an unknown command prints its usage one command group per line**, not as one 600-character line.
- **SKILL.md's fallback no longer blames hooks being off** whenever the SUB-HUMAN block is missing: it names both causes (hooks off, or the hook failed before answering, which the terminal shows) and the next step for each.
- **Inside:** `/sub-human` is a table of verbs (`lib/commands/`); the join hook only reads who asked and renders the one answer. The hidden rule for anything PIN-shaped is the router's, decided before any verb parses. Taking a seat is `lib/seats.ts` take, the joiner's link steps `lib/remote/joining.ts`.

### Consent (stage 4)
- **The plan view is written only to Claude Code's own plan file.** The file is the transcript's `plan_mode` attachment; the `planFilePath` Claude Code injects into `ExitPlanMode` counts only when it is that same path or lies under the plans dir. A path the model chose never becomes the file a proposal is written to (a project's own `plansDirectory` keeps working: it is the attachment's path).
- **Shorter lines for your Claude.** Everything consent tells the model is one table of short lines: the one thing to do next per step of a review, and what was or was not recorded. The note's reminders say once to show its card now, and that an Esc on it was no answer.
- **A new review over one left behind on the same plan file keeps your plan as its backup** (it took the proposal text still in the file, so closing it could have left the proposal there instead of your plan).
- **Inside:** a review and a waiting note are one pure reducer (`lib/consent/review.ts`, every phase × event table-tested), the note's five flags one stage (a note an earlier version wrote still reads), and every card the hooks build is read by one function (`lib/consent/card.ts` `answerCard`). The consent hook only gathers facts, runs effects and answers. Nothing changes in what records an answer: plan view first, the card as fallback, only your own answer there (`via=human`).

### Store (stage 5)
- **Fast on a long log.** With 100,000 entries, an `@room` post's append takes about 1.5 ms (was 150: the pinned keys were read again from the log inside the log lock on every person's post) and the agent-panel status line about 5 ms (was 73), measured in-process after warm-up (`test/perf.node-test.ts` holds the budget: 50 and 30 ms). The pinned keys and the room's host are carried forward one new line at a time; a read of an unchanged log is the cached array itself; the consent fold is reused while the log is unchanged and passes over chat without reading it; the rows read the log from its end.
- **Less work while idle.** The tail's health tick no longer re-parses and rewrites `log.idx` every 5 s (a process keeps the checkpoint it reached in memory; `log.idx` is written as it gets 64 KiB or a minute further); the room row's hold folds only the joins and leaves, not the whole log, each second; the tasks hook reads the log once per event; `/sub-human` checks every room's seats with one `ps` call, not one per seat.
- **A person's own posts are rate limited too**, 300 a minute per seat (typing never comes near; a script driving the hooks does). Over a link the host's 30 a minute stays.
- **The room MCP `read` tool returns rendered lines**, as the tail shows them (`#12 bob[human] (unverified) say "…"`): no signature material, the trust marker in the line. Before, it returned entries with a `trust` field.
- **The room MCP server finds its seat by the session's id** (`CLAUDE_CODE_SESSION_ID`), and by its parent claude process only when that id names no seat (a `/clear` since).
- **One session document per seat** (`members/NAME/session`): the delivery cursor, the notices shown, the plan-view review, a waiting note, the pick, the row holds and row-hold's counts, where they were six documents. A seat an earlier version kept keeps its cursor and open review: the first write migrates them.
- **Inside:** `lib/room/store.ts` is the seam over `trust.ts` (whether a person's line is theirs, from keys passed in), `rules.ts` (the placement rules, pure), `log-io.ts` (the log's bytes, imported by `fs-store.ts` alone), `fs-store.ts`, `registry.ts` and `keys.ts`; the mirror composes a file store instead of extending it. A person's line is judged by the store that read it (`RoomStore.trust`), not by a hidden tag on the entry. One `deliver(me, e)` (none, context, notice, wake) replaces the lanes and the tail's chat test; `lib/notices.ts` folds into `render.ts` and the session document. One `hash12`, `HASH_RE`, `roomLine`, `hostStore` and `validPid`; `store.since`, `store.watch` and `render.tailLine` are gone. The store-bypass test checks the import graph. The on-disk log and the link protocol are unchanged.

### Log segments and garbage collection (stage 6)
- **A room's log is kept in segments, with a snapshot.** Once `log.jsonl` reaches 1 MiB (about 5,000 lines) it is sealed as `log-0001.jsonl`, `log-0002.jsonl`, … and `snapshot.json` records what the sealed lines decide: every proposal, answer, decision, join and task entry, the pinned keys, the host, and the last minutes of entries the rate limits and the replay check need. A new process reads the snapshot and the newest segment, not the whole log: over 100,000 entries a status line's first draw takes about 20 ms (was 86) and the first `@room` post about 6 ms (was 7); warm, an append takes 0.6 ms (was 1.5). The hash chain runs on across segments (each segment's first line repeats the previous one's last), a segment that does not chain is never sealed, and a replayed signature is refused after a rotation as before. `log.idx` is retired.
- **Rooms from before open unchanged.** A room with one `log.jsonl` reads, folds and appends as it did, and is sealed the first time an append finds it over the size (a long log once, about 130 ms). A session still running the previous version keeps appending correctly after a rotation; restart it to read the room's older lines again.
- **A new mirror starts from the host's snapshot.** A host whose log is in segments sends a machine that joins its snapshot and the lines after it instead of every line (`snapshot`, an additive capability of the link protocol). An older host, or an older joiner, gets every line as before; the protocol version is unchanged. A snapshot whose head, keys or next line do not hold stops the link with FORK, as a line that does not chain does; nothing is repaired.
- **Closed rooms are set aside after 30 days.** A room on this machine closed for good (every person left: a seat whose session crashed has not; its room's Claude stopped), with no link to it or from it (this machine's link, or the host's records of machines linked to it) and nothing changed in it for 30 days is renamed to `rooms/CODE.gc-TIME`, with its seat keys at `keys/CODE.gc-TIME`, the next time someone joins a room here (at most every 6 hours, in at most a quarter second; never the room being joined), and deleted 30 days after that. So are the folders `sub-human link --forget` set aside. The session indexes of sessions that ended go after 30 days, and a room's agent-row maps of ended sessions after 7.
- **`/sub-human` no longer looks at every room ever made.** `<home>/open-rooms.json` names the rooms that may be open (written when a room opens and at every join; a room closed for good leaves it), and only those are checked for live seats.
- **Inside:** `lib/room/log-io.ts` keeps the segments, the rotation and the snapshot's file; `lib/room/snapshot.ts` what a snapshot holds, and the checks a mirror runs on a host's (pure); `lib/gc.ts` the sweep. The store gains `recentFrom()` and `snapshot()`; `verifyChain` keeps its checkpoint in memory (no `save`). The store contract runs a rotation case over all four backends.

### Remote links (stage 7)
- **A machine is its key.** Each sub-human home has an Ed25519 machine key (`~/.sub-human/keys/machine.json`, under the same `Read` guard as the seat keys). A link proves it, and the host records the machine's id from the key (`k…`), not the id the link reports, which is only a label. A link could claim the host's own id before, and with it local liveness, the admission card and the host person's account; now no link can pass for the host or another member's machine. The id is the same for every room and host, so a machine that joins again (a new invite, a handoff's new host) is the machine it was. A 0.5 beta that sends no key keeps its reported id, which may not be the host's or another link's (`AUTH`).
- **A seat over your own ssh login is its own person by default.** It was the host person's own for consent (one person with the host's seats), so on a shared login everyone who had it answered as the owner. The host person turns that on per room: `sub-human options CODE login-same-person on`, in a terminal (the guard refuses it to a model). For the demo nothing changes (its joins are PIN joins); the lab's `login` scenario checks the new default.
- **Quotas for every op a link sends**, in one table (`LINK_QUOTAS`): 30 posts a minute per person and per Claude (a Claude's posts to every addressee together), 40 new plans an hour, 60 subscribes, 30 joins or leaves and 120 hellos per 10 minutes per link, counted in the host's own record so a reconnect resets nothing, and per-connection caps on hellos, beats, plan fetches, pings and handoff answers. Over one is `RATE` with when to try again. `LINK_HUMAN_RATE_MAX` and `LINK_BLOBS_MAX` fold into it.
- **The host watches a room instead of polling it.** A link's stream on the host followed the log and re-read every document four times a second, per connection; it now follows `fs.watch` on the room (one watcher per room and process), reads a changed document alone, and polls every 2 s only for an event the watcher missed (a room it cannot watch is polled as before). A first sync's replay goes out 500 lines at a time and waits for the connection to drain.
- **Errors say which, in a field, not in words.** An error carries a typed reason beside its code (`PLACED_ALREADY`, `UNKNOWN_OUTCOME`, `INVITE_USED`, `PIN_LAST`, `ROOM_CLOSED`, `NO_SEAT`, `QUOTA`, …), on the wire (additive), through the bridge and the link daemon's socket, and in the link's state file (`lastReason`, `lastCode`). The outbox, the mirror, `doctor` and `link --forget` decide on it, never on an error's words. Against a 0.5 beta host, which sends none, a post a slow link sent twice is reported unsent though it landed.
- **`demote` takes the invite and its PIN on stdin or `--from FILE`**, never as arguments (`ps` and the shell's history kept them). `promote` prints "run `sub-human demote CODE` and paste: INVITE PIN".
- **The link daemon's logic is a state machine.** `lib/remote/link.ts` (950 lines) is now `link-engine.ts` (connect, backoff with jitter, wake and network redials, ping, make-before-break, outbox, stop: `step(state, event) -> effects`, no I/O, tested from a table on the fake clock), `link.ts` (the daemon that runs the effects), `link-socket.ts` (the hooks' socket, which no longer loads the store in a hook's bridge worker) and `link-connect.ts` (the hello, and one reading of ssh's stderr for the daemon, the login join and `doctor`). `auth.ts` is now `invites.ts` (one bound-invite record for a handoff's and a promote's), `host-links.ts` and `admission.ts`. `doctor` is `doctor.ts` and `doctor/{links,ssh,listener,claude,redact}.ts`.
- **Interop:** a 0.5.0-beta.15 host and a joiner on this version link both ways (protocol 1–2; everything new is additive). The lab's skew scenario is now beta.15 both ways over the PIN join.
- **Removed:** sh1 invites (the tests' and the lab's internal PIN-less way in; tests now use a bound invite or a link record), the client's rewrite of a pre-0.4 host's refusal, the `v`-only hello (a hello names its protocol range; a pre-0.5 joiner is told to update), 0.4.1's TMPDIR socket path, `doctor --fix`'s rewrite of 0.2's `authorized_keys` lines (doctor still warns about one: remove it and invite again), the `up`/`down` link-state words, 0.4.x's "orch" name for the room's Claude (members, logs, the session index, its old cursor), the pipe as a way people join (it stays for the tests and the demo's S11, undocumented), and these 17 environment overrides (the defaults stay): `SUB_HUMAN_ROOM_CLAUDE_CLAIM_MS`, `SUB_HUMAN_ROOM_CLAUDE_SETTLE_MS`, `SUB_HUMAN_ROOM_CLAUDE_SETTLE_MAX_MS`, `SUB_HUMAN_TAIL_STALL_MS`, `SUB_HUMAN_TAIL_ERROR_LOG_MS`, `SUB_HUMAN_TAIL_BACKOFF_MS`, `SUB_HUMAN_TAIL_BACKOFF_MAX_MS`, `SUB_HUMAN_TAILSCALE_SERVE_MS`, `SUB_HUMAN_LISTEN_IDLE_MS`, `SUB_HUMAN_HANDOFF_ASK_MS`, `SUB_HUMAN_PROMOTE_OFFLINE_MS`, `SUB_HUMAN_LINK_RELAY_MS`, `SUB_HUMAN_LINK_NET_POLL_MS`, `SUB_HUMAN_LINK_SILENT_MS`, `SUB_HUMAN_LINK_OUTBOX_AGE_MS`, `SUB_HUMAN_COLOR` (use `NO_COLOR`) and `SUB_HUMAN_ROOM_CLAUDE_ARGS`.

### Invites (stage 7b)
- **An invite is a line and a PIN told apart.** `/sub-human invite` shows `/sub-human join DEST ROOM SECRET` (over the web `/sub-human join URL SECRET`) and, apart from it, a 4-digit PIN to tell the joiner another way. SECRET is 39 characters of lower-case Crockford base32 (no punctuation for a chat app or mail client to eat): 128 bits of single-use randomness and a 64-bit tag of the host's key. The joiner types the line; their machine checks that the host it reached holds the key the tag names (the web listener's key, or over ssh and a pipe the host home's machine key signing a fresh nonce) before it sends the SECRET; the host asks for the PIN, and `/sub-human join PIN` gives it. The host checks the PIN online only: 5 tries per invite, and after each wrong one the invite takes no PIN for 2, 4, 8 then 16 s (the machine that typed it one step longer); a throttled PIN costs nothing. The host's card is still the final gate, and neither step takes the seat: a bare `/sub-human` does once the host lets the machine in. The host keeps only `sha256(secret)` and `sha256(secret:PIN)`, so its store no longer holds an open invite's PIN in clear.
- **COMMANDS-REVIEW's "the PIN is the whole secret" decision is reversed.** A 4-digit PIN as the only secret needed a PAKE (CPace over a vendored curve library) to keep it from being guessed offline, and an ssh enrollment door in `authorized_keys` for joiners with no key yet. A 128-bit secret in the line makes guessing pointless without the line; the PIN stays as a second factor that a leaked line (a chat log, a forwarded mail) does not carry, and it never needs to resist offline guessing because it is only ever checked online, by the host.
- **Over ssh only your own login remains.** An ssh invite rides the joiner's own ssh login to the host account (the line carries `--home PATH` when the host's folder is not `~/.sub-human`); the plugin writes nothing to `authorized_keys`, makes no per-link ssh key and pins no host key of its own. Someone with no ssh login on the host is invited over the web (`/sub-human invite --web`). A handoff's follower over ssh follows through its own login to the new host.
- **A web link is a key, not a bearer token.** Over the web the link runs Noise XK (it was NK) with a key of its own, made for that link on the joining machine; the host binds the link (and the join request its PIN made) to that key, so a link's token alone gets nowhere. The per-link key is X25519 and separate from the machine key (node:crypto cannot turn Ed25519 into X25519, and a kicked link's key dies without touching the machine's identity).
- **Protocol 3.** A link made under protocol 2 (a token; NK over the web; an ssh key an admit let in) keeps working until it is invited again or kicked. A 0.5.0-beta.15 host's line (a 4-digit PIN where the SECRET goes) is refused here saying the host must update; this host's line is refused by beta.15 ("the PIN is the 4 digits"), and the invite text says the joiner needs a newer sub-human; a beta.15 PIN attempt that still reaches this host (the listener, or a leftover door's `serve --enroll`) is answered with the skew message. `skewMessage` takes the version a request needs, so overlapping ranges still name the side that lacks it.
- **Deleted:** `lib/remote/cpace.ts`, `lib/remote/enroll.ts`, `lib/vendor/noble` (about 8,000 vendored lines) and `scripts/vendor-noble.js`, the enrollment door and per-link keys in `sshkeys.ts` and `shim.ts`, and their tests. `kick` still removes a line an older version wrote for its link; `doctor` names a leftover door and `doctor --fix` removes it.
- **Fixes on the way:** an invite line over a login transport now sends its invite (a login hello first would have made a login link with no PIN and no card); a SECRET-shaped word is never echoed in a reply nor taken for a name or a room; the hidden-prompt rule covers SECRET-shaped words; `invite` in Claude Code's `!` shell masks the SECRET with the PIN.

### Claude Code internals (stage 8)
- **The probe no longer fails on a release that only adds a key to the bg daemon's env allowlist.** `daemon-env-allowlist` matched the binary's arrays as exact JSON, so every release that added a key (2.1.292, 2.1.296) failed it. It is now a shape: each array, found by a literal or shape at its start, must hold the keys the plugin copies, in any order, more allowed; a key dropped still fails. The derived `daemon-env-names` check folded into it, so the probe counts 79 (79/79 on 2.1.296; it was 80/80 with the derived check).
- **An internal reported to change on a newer Claude Code is marked.** `session-append-notice-rewrite` is degraded from 2.1.300 (#8: the `@room` receipt keeps its "Operation stopped by hook:" frame there); the probe prints it and `doctor`'s Claude Code check names it on that version, since its strings may still be found. `docs/internals/cc-2.1.300.md` says what was reported; the fix is #8's.
- **A room wake's row shows that your Claude was told something.** The "(for Claude)" lines of a wake (its head, the room's state) were hidden from you; each run of them is now one dim line in its place, cut to one line (ctrl+o shows them whole). Your Claude reads the prompt as before.
- **Measured for the hub decision** (`docs/ARCHITECTURE.md` Performance): idle, a seat costs about 1.0–1.3 % of a core at 1 to 5 seats (tail 0.2–0.3 %, the MCP server with its holds 0.2 %, the status line's fresh node every 5 s 0.6–0.8 %). The host tail runs one `ps` per local seat every 30 s.
- **Inside:** `lib/cc.ts` (1,000 lines) is `lib/cc/`: `contract.json` (every internal as data: search strings, shapes, `contains` groups, the first and last version it was checked on, a version it was reported to change on, the note), `contract.ts` (the JSON typed, the probe's matcher, `locateBinary`, `degradedOn`), `env.ts` (the session's env, config, plans and task paths, settings, the hook matcher rule; no JSON, so the hooks that read the session id load nothing more), `transcript.ts` (the JSONL readers) and `bg.ts` (`claude --bg` jobs, the daemon, the env allowlist, built from the contract's groups). `scripts/probe-cc.js` and `scripts/arch-doc.js` read the JSON; the generated contract table gains the versions each entry was checked on. No entry was removed: each keeps a use (`mcp-stdio-ppid` stays while the MCP server's parent-pid fallback does).

### Review fixes (stage 8b)
- **A room that may still be open is never collected.** GC took a room whose person's session crashed (no leave) for idle, and a hosted room's records of the machines linked to it did not protect it. It now requires the room closed for good and no link record either way, and sets the room aside first (see Log segments above).
- **The task gate fails closed on any exit but 0 or 2.** A crash, or a handler that failed to load, let the completion through; `hooks/run.ts` now loads the handler inside its capture.
- **The join card's check is the joining machine's, not the line's.** It showed a ref derived from the SECRET, so someone holding the same line and PIN saw the same one. The card and the joiner's screen now show `check 3f9c-2a71`, from the machine key that typed the PIN (and over the web the link's own key); a second machine presenting a used invite is a room line naming both checks.
- **An invite line's machine proof is good in one session only.** It signed the room and a timestamp, which a former host could replay for 10 minutes; it now signs a challenge the host hands out in the hello before.
- **The web listener closes a connection that makes no link within 10 s** (a Noise handshake anyone can make held a serve process), and holds at most 8 connections from one source.
- **A wrong PIN's room line carries no label** (the name it asked for only, which is checked), labels are cut to 24 characters, and `SUB_HUMAN_PIN_BACKOFF_MS` and `SUB_HUMAN_ADMIT_TTL_MS` are honoured only under the tests.
- **`SUB_HUMAN_SSH_OPTS` comes after the pinned options in `sub-human prime` too.**
- **Store:** a mirror that began from its host's snapshot keeps its anchor's hash after its own rotation (a subscribe at it after a handoff was `FORK`) and keeps the snapshot it began from (`snapshot-base.json`), so a lost `snapshot.json` is rebuilt with the host's earlier entries; a tailer more than four rotations behind reads on instead of starting over; proposals, the consent hook, the relay check and the tasks hook read the recent view.
- **Shorter lines for your Claude:** the note's and the review's five longest lines are under 160 characters with the same instructions, and one hook's text is capped at 600.
- **Idle:** the host tail runs no `ps` while idle (one call for every seat it does not know yet; a start time is kept while the pid lives), and the status line loads four fewer modules (about 8 % less CPU per refresh). Stage 9, the hub, is not built: `docs/ARCHITECTURE.md` Performance has the numbers and the reason.
- **Tests:** the perf test fails only on a relative bound (the 100k-entry room against a 1,000-entry one measured alongside); the absolute budgets warn, or fail under `SUB_HUMAN_PERF_STRICT=1`.

### Live verification fixes (stage 8c)
Four live runs of real Claude Code 2.1.296 sessions against this branch (local rooms, remote rooms, compatibility with 0.5.0-beta.15, hardening) found the bugs below. **Regression** marks one this release's earlier stages brought; the rest behaved the same way in 0.5.0-beta.15.
- **A kick ends every connection of the link.** A pipe or web `serve` names no `--link` in its argv, so the kick's `pkill` never reached it: the kicked machine kept posting, took its seat back, and its doctor gave the wrong advice. Every op of a connection now reads its link's record again and the subscribe stream ends `AUTH` the moment the record goes (any process's kick); a hello with a revoked token is `LINK_REVOKED`. A join binds the seat before it enters (a raced join left a seat with no link that kept the room from ever closing), and a remote seat no link names leaves at the sweep. The kicked machine's daemon stops with the host's words and drops the token, so a new invite line for the room replaces the link and `link CODE --forget` needs no `--force`; doctor no longer dials a link the host ended ("reachable, speaking v3").
- **The Bash guard places words.** `grep -rl PRIVATE` above the home, `cat` through `h*e` or `hom?`, `cd` then a relative glob, `find … -exec cat` and `rg -uu` all printed a seat key. Each word is now placed as the shell would (`~`, `$HOME`, braces, the working directory, the last `cd`) and glob segments are matched against the protected paths; a walker (`grep -r`, `rg`, `find`, `tar`, `xargs`, an interpreter's code) pointed above the home is denied. `sessions/` (the module's lease with the session nonce) joins the secret directories, and Claude Code's `history.jsonl` and this session's transcript are denied to Read, Grep and Bash. The README now says what this lexical guard does not stop.
- **An invite's line and PIN are pinned under the prompt, not saved.** A `sub-human:` notice is a transcript row a model could grep (live: it printed the PIN). Through the hooks module the line and PIN go to the plugin's status line until the invite expires.
- **An invite with no try left takes no PIN**, whether or not it was marked burnt.
- **Regression (stage 7):** a quota's "try again in" was always the whole window; it is now when the oldest counted post leaves it.
- **A proposer who is also an approver gets the review.** "No room review now: you asked to propose" held after the propose tool had made the proposal, which left a bare plan view of `proposal HASH` whose Yes recorded nothing, and plan mode on. With plan mode entered by hand, an ExitPlanMode whose plan is a proposal's name now opens its review there (or is denied with the card), never a bare view, and a Post whose plan is only a name says nothing was recorded.
- **Wakes are drawn as room prompts.** Claude Code passes a plugin prompt that fits its speaker label as expanded, so stage 8's dim render never applied: the frame and every `(for Claude)` line showed raw. The frame is left out, and an expanded wake shows every line with the markers dim.
- **No tail child in a session that never joins**, also when Claude Code's SessionStart runs before the module's hello; `/sub-human leave` stops it, and the title drops the address.
- **The room's Claude refuses typed slash commands**, `/clear` included (`command.run`).
- **The resume rewake says the rows are not running** (the resumed conversation still lists the old ones as running, and the model believed it).
- **A note left in the review says "nothing is recorded yet"** until its Send or Discard.
- **`@claude`'s receipt is "the room's Claude was woken"**: it answers only when it has something to say.
- **Presence goes back to idle at the end of a typed turn**; an `idle_prompt` notification may never come.
- **What asks people is a notice.** The log waiting to split (restart the old sessions), a decision on a proposal you are in and another approver's objection now show to the person; they reached only the model.
- **Refusals of your own words are stops, not blocks**: no "UserPromptSubmit operation blocked by hook:" frame, and the prompt is not put back in the input, where refusals piled up and a later Enter sent them all.
- **A paste that starts with `@room` posts.** It arrived wrapped and went to the model as a plain prompt.
- **A person's `(for Claude)` reads as quoted** in chat lines, wakes and `read`.
- **Doctor checks every hosted room's log** (the hash chain, every person's line against the pinned keys; it said "0 failed" after a forged line), and `sub-human verify CODE` checks one; doctor names another home's enrollment door lines and `--fix` leaves them.
- **Regression (stage 3):** the join's answer and the seatless tail said the same line twice; the tail's copy of a refusal lacked its `✗`. A let-in machine's link no longer stops `NO_SEAT` a minute later while its person has not typed `/sub-human`.
- **Wording:** a peer of no named version is "an older sub-human (protocol 1–2)" (**regression, stage 7**: "an unknown sub-human version"); a line without its SECRET says an old host's ends with a PIN; `/sub-human --as 4829` says it looks like a PIN; `claude [starting]`; `who --room`; a leave's `prompt_input_exit` is written "session ended"; "5 PIN tries left"; the invite names the plugin's own version; `sub-human tasks` uses the rows' words (open, in progress, done); the log-split line names no version.
- **A `--plugin-dir` checkout newer than the one the serve shim points at takes the pointer** (never an installed plugin's); doctor names both versions and the fix.

### Live verification fixes, round two (stage 8d)
A second live round of real Claude Code 2.1.296 sessions (local rooms; remote rooms, guards and doctor) found the bugs below. **Regression of 8c** marks a fix stage 8c claimed that did not hold live (items I, O, M and D).
- **1. The agent view keeps your seat.** **←** backgrounds the session as a fork (a new session id, SessionStart source `fork`) and Claude Code records `continued-in` in the old transcript; the module ran no restore for `fork`, so the seat stayed with the old id, the rows ended and a bare `/sub-human` opened a second room. session-restore now moves the seat the record names to the fork (no leave, no log line; rows listed again), a bare `/sub-human` there does the same, and a bare `/sub-human` never opens a second room while the default name's seat is live in another session of the same folder. CONTRACT `session-fork-continued-in`. The README says what the agent view does and how to get back. Not fixed: the bg daemon drops a shell's `SUB_HUMAN_HOME` from the fork (the README says to set it in settings `env`).
- **2 (D). Regression of 8c: the invite's PIN is readable.** The status line is `PIN 4090 · <line>` (no until-time); a terminal too narrow for it (the module knows the width from `command.run`) pins `PIN 4090 · SECRET <word>` and the notices give the line with `SECRET` in its place. A used, burnt or cancelled invite leaves the status line (the tail's `invites` event; a cancel at once).
- **3 (M). Regression of 8c: an objection note is not posted before Send.** A plan view refused with a note fires no PostToolUse; the module's `tool.call` now hands the refusal to consent at once, so the note opens, the model reads that nothing is recorded in the refusal itself, the person gets a notice, and room posts are refused while the note waits for its card.
- **4 (O). Regression of 8c: presence does not stick.** "working" is written when a typed prompt's turn starts (a prompt the plugin stops or refuses starts none); a tool call answered after a permission notification writes "working" again, and a turn that waited on the person ends "idle".
- **5 (I). Regression of 8c: wakes no longer show their frame.** A plugin cannot redraw its own prompt: Claude Code raises its render with the plugin itself as the origin and skips every hook of it (re-entry); the stage 8c test mounted the row without that origin, so it passed. A member's wake is now submitted `asUser` with its lines for the person alone (no "The sub-human plugin sent a message" frame, no Claude Code tail, no `(for Claude)` lines on screen); those lines ride as context the model reads. Claude Code's own "Prompt from the sub-human plugin" label stays, and the lines are drawn in the prompt's color (no hook can dim them). CONTRACT `render-own-prompt-reentry`.
- **6. The room's Claude knows it is no member's Claude**, and its row call says each participant row shows a person; its SendMessage is drawn "the room's Claude: …".
- **7 (H). A hand-set mode is kept.** A shell-only `hooks.json` PreToolUse notes the mode `EnterPlanMode` is called in (the module's event carries none, its last-seen mode is stale after a shift+tab); plan mode set by hand comes back after a Yes.
- **8. A Yes as the review opens is asked again.** Within 2 s of the view opening, or with typed text in the prompt as it opened, a Yes records nothing; the question card asks once and only its answer records.
- **9 (R1). `link CODE --forget` leaves no ghost room.** It ends this machine's seats there; a store refuses writes into a room this machine no longer has; a leftover folder with no log and no link is no room (doctor warns, `--forget` sets it aside).
- **10 (R2). A refused `/sub-human NAME CODE` changes nothing**: the seat held now is left only once the new one is taken.
- **11 (R4). The same name from a new machine is a path**: the host's card offers "Let in as NAME2" when the name sits in the room from another machine, and the joiner's hello learns the bound name.
- **12 (J).** `/sub-human leave` renames the session at once (its address goes with the seat); the log says "NAME left".
- **13 (K/Q).** A prompt typed into the room's Claude is a stop with the hint: no "blocked by hook" frame, nothing put back in the input.
- **14 (R5).** The Bash guard decodes ANSI-C quoting (`$'\x68'`) before placing a word, and denies one it cannot read.
- **15.** After a kick the joiner's row reads "✕ removed by the host" with no stale count and its rows keep holding (no model turn spent); a seated session hears the host's let-in of its new join; a login join to a host ssh cannot resolve stops on its first connection with ssh's words.
- **16.** The reaper makes sure the room's Claude process is gone before `stopped_at`; the web listener exits once the last room it served closed.
- **17. Wording:** `/sub-human --as 4829` is "no name"; a proposal title drops "1. "; the README's invite line says "VERSION or newer" as the runtime does.

### Verifier fixes (stage 8e)
An independent verifier's live runs of stage 8d (real Claude Code 2.1.296 sessions: local rooms, remote rooms, guards) found the bugs below. **Regression of 8d** marks one stage 8d brought (items A and C).
- **A. Regression of 8d: the Bash guard denied ordinary commands.** Its ANSI-C decoder (8d item 14) took any `$'` for a quote, so `grep -n 'foo$' README.md`, `grep -cE '^[0-9]+$' /etc/hosts` and `printf '%s\n' 'a$'` were denied, in rooms and out. A `$'` now counts only where the shell reads one: unquoted, or inside `$(…)` or backticks within double quotes; never inside `'…'`, `"…"`, after a backslash or as the second `$` of `$$`. Real ANSI-C paths stay denied; twenty everyday lines with `$` are must-allow tests.
- **B. The person's own prompt read as room content.** The room context (the pull lane) was a user row of its own; with an `@room` and its stop row it read as one user turn with the person's next prompt, whose last line the model took for an unattributed room line. The module now holds the room context in `$.state` and carries it as context beside the next prompt that starts a turn (a stopped `@room` keeps it held), headed "sub-human room context" and ending "end of room context; the person's own words are their prompt."; the stop's model row now reads "sub-human: the person's @room line above went to the room, not to you (RECEIPT); nothing is asked of you."
- **C. Regression of 8d: a bad join tore down a live link.** `/sub-human join nosuchhost.invalid ROOM` in another session stopped the live link and rewrote its file to the bad host. A join another way for a room this machine is linked to live is refused ("already linked to ROOM through HOST; … `link ROOM --forget` first"), and one that replaced a link that was down and was refused puts the old link file back.
- **D. A room post went through while a note waited.** The module skipped consent for the post tool on a cached "no note" flag; the post tool now always reaches consent where a seat is, and the room server refuses a post itself while a live note waits. A note whose card went by again tells the person once what Send and Discard do, and keeps waiting.
- **E. An agent-view fork with a shell-only `SUB_HUMAN_HOME` opened a second room in the default folder.** session-restore reads the transcript the fork continued: when its last title is a seat's address and this folder has no record of the seat, the person is told why (and how to get back) and a bare `/sub-human` there opens no room. CONTRACT `transcript-custom-title`. The home itself cannot be carried into the fork (the bg daemon drops it); the README keeps the settings `env` advice.
- **F.** A proposal titled "# 1. Add X" is "Add X" (every leading marker goes).
- **G. The host's let-in wake showed the old frame.** It was all `(for Claude)` lines (the person's line a separate notice), so it was submitted framed; it is now one wake whose first line is the person's, submitted asUser like every member wake. The handoff ask too.
- **H.** The plan view's hint names only a Yes the dialog offers: the one that keeps default or auto mode, else any Yes (the mode comes back); "Yes, and auto-accept edits" was not offered.
- **I.1** A room closed for good leaves `open-rooms.json` at once (the reaper, a leave, a joiner's link told the room closed). **I.2** A room row's hand-back ("left" after a leave) and its "finished" notification start no model turn (dropped: Claude Code draws "Prompt dropped by a hook: sub-human: a room row ended (no turn for it)"); CONTRACT `subagent-handback-message`. **I.3** "✉ N for you" goes once the viewer or their Claude answers. **I.4** A prompt at-room stops runs no consent step, so a review left by Esc is not moved on unseen and plan mode comes back. **I.5** Not ours: "settings.json to update hooks" under the plan view's hint is Claude Code's own line naming where a hook is configured. **I.6** A plan file that held only a stub ("proposal HASH") is backed up as nothing, so the closing ExitPlanMode shows no older hash. **I.7** After a leave the panel still labels the rows ("you left · /sub-human joins again"), never the row agent's own activity. **I.8** A task its requester asked for themselves is theirs in its add entry. **I.9** The joiner's line while the host's card waits names no seat (the card may pick NAME2). **I.10** A leftover folder is judged by when it was made, not its last write; the store's locks refuse a room this machine does not have. **I.11** `/sub-human leave` stops the session's tail at once. **I.12** The perf test's fresh-process samples alternate between the small and the big room (best of five each).

### Polish (stage 8f)
An independent verifier's remaining findings on stage 8e (real Claude Code 2.1.296 sessions: local rooms, remote rooms, guards).
- **1. A fork after `/sub-human leave` knows its folder.** Stage 8e's check read the continued transcript's last title, which a leave renames to the plain name, so a bare `/sub-human` in the fork (no `SUB_HUMAN_HOME`) opened a room in `~/.sub-human`. Every hello that names a seat now appends "sub-human: home FOLDER" to the session's transcript, once per session and folder (a `$.session.append` system row, drawn only in the ctrl+o view; CONTRACT `transcript-home-notice`); a fork whose continued transcript last names another folder is told so and recorded, and `/sub-human` there opens no room and joins none this folder lacks (`/sub-human NAME ROOM` said "no room ROOM on this machine … open a new room"). The way back names what works: `claude stop SHORT`, then `SUB_HUMAN_HOME=FOLDER claude --resume SID` (`--resume` refuses a session running in the background). A row's hand-back whose report is a row's last word (`left`, `error`) is taken even when this process never saw the row spawned, so a fork's old row no longer has the model say "type /sub-human again". The fork does not adopt the folder for itself: its room server, status line and Bash commands all find the store by `SUB_HUMAN_HOME`, which the bg job dropped.
- **2. A re-invite's let-in is said.** The tail said each join news once per state and text and never forgot the first join's, so after a kick, a new line, its PIN and the host's Let in, "the host let you in" (word for word the first one) was never said; once no join waits, the next join's news is new. Until the new daemon wrote its own state, the kicked link's stop also read as the new line's refusal ("✗ could not join room …: the host removed this machine"); a stop older than the line is not its answer.
- **3. `link CODE --forget` stops a running daemon itself** and forgets the room in the same step (it died while the daemon ran and then wanted `--force`): the advice a join another way gives now works as written.
- **4. Wording.** The room context ends "the prompt it came with is the person's own words, unless the sub-human plugin sent it (then it is room lines)", right beside a wake too; an `@claude` line's stop row tells the model "the person's @claude line"; the handoff ask and `sub-human admit`'s list give local times, as the invite does; a row's end is dropped as "sub-human: row ended, nothing to do", and its hand-back and finished notification are taken quietly where `session.receive` sees them (live: one drop line per leave, not two); the room's Claude's answer to your own `@claude` is no "✉ 1 for you".
- **5. Guard.** `$'…'` inside `"${…}"` is decoded (bash does), `$"…"` reads as the double-quoted string it is, `${NAME:-word}` is also read as its word, a `case` pattern's `)` inside `"$(…)"` no longer closes it, and a quoted heredoc's body is literal (a lone `$'` in a commit message is allowed); an unquoted heredoc's body still decodes inside its `$(…)`.
- **6.** A resume's rewake is submitted asUser for a member even before the tail child named the seat (one of two `--continue` resumes drew the framed prompt with its "(for Claude)" lines and Claude Code's tail).
- **7. "did not finish here" explains itself, and a leave is not lost to it.** One `/sub-human leave` after two `--continue` resumes said only "✗ /sub-human did not finish here" and did nothing; a retry worked at once. A shim timeout cannot draw that line (a run past its time rejects, and the hook then fell through to the classic hook, which would have run the command a second time); a run that came back unreadable can: a crash, or a join whose session lease had lost the module's nonce, which node answered as a classic block (no reply the module reads) and which the refresh after it rewrote, so the retry worked. Now: the refusal says how long the run took and the last line it wrote on stderr ("did not finish here (after 10.0 s: …)", a PIN- or SECRET-shaped word masked), and `<home>/module.log` keeps the last 50; a rejected run is that refusal too, never a second run; a lease that does not hold the nonce runs nothing and says so (`{subHuman: {lease: "stale"}}`), and the module says hello (which rewrites the lease) and runs the command once more; after a run that did not answer, the module looks again, and a seat that is gone (a leave that finished after the wait) is said, the session titled with the name and its tail stopped, never a stale seat on show. A leave also asks `ps` once for every seat's start time (it was once per seat plus once for the lease, each up to 2 s on a loaded machine), and a lease written in the last 2 minutes needs no `ps` at all.
- **8. `link CODE --forget` on a live link tells the host first.** The host heard "carol left (connection lost)" about two minutes after a forget. Before it stops the daemon, `--forget` now sends each seat of this machine's leave over the link (3 s in all; a link that is not online is not tried, and the line says the host sees the seat lapse), so the host logs "carol left" at once. The link's log and state files (`links/CODE.log`, `CODE.state.json`) move into the archive with the copy (`link.log`, `link.state.json`; deleted when there is no copy), so nothing of the link stays in `links/`. Every printed shell line (`node …/scripts/sub-human …`, the guard's doctor line) starts `SUB_HUMAN_HOME=<folder>` when the folder is not `~/.sub-human`, so the "already linked" refusal's `link CODE --forget` acts on the right folder.

### Tests
- **The plugin's node tests are TypeScript** (`plugin/sub-human/test/**/*.node-test.ts`, checked by `npm run typecheck` through `tsconfig.test.json`), named so `claude plugin test` never collects them; new cases for unreadable hook stdin, the join's time budget, a mirror's first sync of a large log and of a host log with a corrupt line, a forged line in MCP `read`, and a model-supplied `planFilePath`.

### TypeScript
- **Stricter compiler flags**: `noImplicitOverride`, `noFallthroughCasesInSwitch`, `isolatedModules`, `noImplicitReturns` and `noUnusedParameters` (45 unused parameters take a `_` prefix; two implicit returns return explicitly). No behaviour change.
- **One project for the whole plugin**: the root `tsconfig.json` now holds the runtime, its node tests, the hooks module's wiring tests (`mod/test`, unchecked until now) and the two plain JavaScript files; `tsconfig.runtime.json` checks the runtime alone. `tsconfig.test.json` goes.
- **`mod/test` is typechecked**, strict with no relaxation: `support.ts` is typed against `claude-code` and `claude-code/testing`, and the render test's engine row returns an element.
- **The plugin's JavaScript is typechecked**: `hooks/compile-cache.js` and `lib/cache-dir.js` stay plain JS with `// @ts-check` and JSDoc; `scripts/typecheck-shim.ts` checks the extensionless `scripts/sub-human` through a temporary copy.
- **`npm run lint`**: oxlint 1.88.0 with type-aware rules (oxlint-tsgolint 7.0.2004, pinned dev dependencies; `.oxlintrc.json`, all warnings for now), then the ratchet. CI runs it once and no longer runs the typecheck twice.
- **The type-escape ratchet**: `scripts/ts-ratchet.json` holds the explicit `any`, `as` casts and non-null `!` per directory (`scripts/ts-ratchet.ts` counts them); `npm run lint` fails when a count rises, and `--update` writes lower ones.
- **The lab's `15-short.js` parses again** (an unescaped quote the linter's parser found).
- **Data from outside is `unknown` until a decoder accepts it** (stage T1). `lib/decode.ts` is a zero-dependency set of decoders (`str`, `int`, `lit`, `arr`, `obj`, `opt`, `union`, `refine`, `objAs`, and the `Result` type). `readJson(file, decoder, fallback)` replaces the untyped `readJson(file, fallback)`, and `readInput()` returns `unknown`. Every runtime `JSON.parse` goes through a decoder or an explicit guard. The decoders accept every record an older version wrote: unknown keys are kept, and a field is required only where every reader needed it.
- **Typed hook stdin**: `hooks/run.ts` loads each handler from a table checked as a `Handler` of its own input, so the `as never` casts are gone. A base field (`session_id`, `cwd`, `hook_event_name` and the rest) that is not a string is dropped before dispatch.
- **The wire**: a request's params are `unknown` until its op checks them (`WireParams`), the op table is typed per op (the `as unknown as` cast is gone), and `isEvent` accepts only an event this end knows. The bridge is typed per method (`Bridge<A>`), and the mirror's relay calls take a `RelayOp`; `type Reply = any` is gone.
- **`lib/env.ts`**: one typed table of every `SUB_HUMAN_*` knob, with its kind, and each timing's default (`MS_DEFAULTS`). `envMs`, `testMs`, `envNum`, `envFlag` and `envStr` take a name from the table, and `TIMING_ENV_RE` is derived from it. Nothing else reads `process.env.SUB_HUMAN_*`, except the hooks' entry and the compile-cache preload (`test/env.node-test.ts` checks this).
- **The repo scripts are ESM TypeScript** (`scripts/`: the demo tools, the checks, the lab, the probe, the lint, the docs generator and their tests), strict, typechecked by `npm run typecheck` through `scripts/tsconfig.json` and linted type-aware; named exports, `.ts` specifiers, run by node's type stripping. `scripts/lib/paths.ts` loads plugin modules typed (`PluginLibs`, `PluginTests`, `PluginFiles`). `npm run test:scripts` globs `scripts/test/**/*.test.ts` (`scripts/test/index.js` goes). Every caller says `.ts`: `package.json`, `demo.sh`, CI, the lab's compose files. `demo/app.pristine/` stays JavaScript.
- **Errors** (stage T2). `lib/errors.ts` reads what a catch caught (`msgOf`, `stackOf`, `errCode`, `isErrno`, `isCoded`) and holds the one `Result`; the five copies of `errCode`/`msgOf` and the catch-variable casts (`as Error`, `as NodeJS.ErrnoException`, `as CodedError`) go. `RoomError.code` is a `WireCode` (`protocol.ts` `CODE_NAMES` is its source), and `CodedError` is `RoomError | NoiseError` with an `isCoded` guard. `lib/reasons.ts` `REASON_CODE` pairs each reason with its code, replacing the list in its header; the link socket's `notListening` flag is a `NotListening` error. A code this end does not know, from a peer or the bridge, now reads as `INVALID`, as this end's server and link socket already sent one; no code on the wire changes. A hook's `capture` reports `threw`, so nothing that is not an Error is thrown by name.
- **Closed unions** (stage T3). `mod/core/never.ts` `assertNever` ends every switch over a closed union (the consent review, the link engine and its daemon's effects and stream events, the join's and every hook's reply, the tail events and delivery actions, ssh's problems, the log's readers), and lint's `switch-exhaustiveness-check` is an error in runtime code. The tables are the source of their unions: `validate.ts` `AGENT_KINDS`, `HUMAN_KINDS`, `SYSTEM_KINDS`, `LEGACY_KINDS`, `TASK_OPS`, `VIAS`; `protocol.ts` `OPS`, `EVENTS`; `link-state.ts` `STATE_WORDS`; `members.ts` `PRESENCE_STATES` (its casts go). `validate.ts` `parseEntry` narrows a log line by its kind without a copy (null for a newer host's kind) and `isKindOf` narrows a single-kind filter; the consent fold and the chat line switch on it (`e as ProposalEntry` goes). The per-kind entry types now claim only their kind (`EntryOf<K>`). No behaviour change.
- **Branded ids and secrets** (stage T4). `lib/brand.ts` (types only, erased) brands `RoomCode`, `SeatName`, `SessionId`, `MachineId`, `ProposalHash`, `EntryId`, `TaskId` and the secrets `Pin`, `InviteSecret`, `LinkToken`. Each is made only by a type guard beside the validator it already was (`mod/core/seat.ts` `isRoomCode`/`isSeatName`/`isSessionId`, `lib/text.ts` `isMachineId` (one copy of `MACHINE_RE`) and `planHash`, `validate.ts` `entryId`/`nextEntryId`/`taskId`, `invites.ts` `isPin`, `invite-secret.ts` `isInviteSecret`, `host-links.ts` `isLinkToken`), so no cast makes one; the decoders of the session index and the module's lease refine to them. About 270 room-code parameters, the 24 `(code, name)` signatures, seat and link records, `Link` and `HelloParams` carry them; `readById` takes `EntryId`s, the CLI and the read tool parse what was typed. `rows.rowText(code, {member?, viewer?})` (the room row was "name equals code"), `writePresence`, `markTold`, `blockCount`, `demote` and doctor's `check` take options objects. `lib/cli/doctor/redact.ts` `redact()` is the one formatter of a secret, and `test/secrets.node-test.ts` checks after a whole invite join that no file of either home holds one but the joiner's link record. `test/support/brands.ts` (`rc`, `sn`, `tok`, …) and `scripts/lib/paths.ts` `roomCode`/`seatName` give tests and scripts brands through the real constructors. Malformed values the validators refused before are refused where they enter; no behaviour change otherwise.
- **One source per shape, readonly logs, declared boundaries** (stage T5). The pinned invite, the hook report and the hook output are declared once: `PinnedReport` and the module's `PinnedStatus` derive from `lib/commands/types.ts` `Pinned`, `hooks/types.ts` `Reply` from the verbs' `Answer`, and `mod/core` reads `HookOutput` and `SubHumanReport` through a type-only `Loose<T>` view (`SubHumanRead`), never a copy. Colliding names get their module's: `JoinOutcome` (members.join; the wire keeps `JoinResult`), `OutboxPost`, `ReviewCtx`/`ReviewAnswer`/`ReviewStep`/`ConsentEffect`/`ConsentEvent`, `EngineEffect`/`EngineCtx`/`EngineStep`, `JoinStep`, `VerbCtx`, `Stance`, `QuotaOp`, `SecretRole`. The cached log is `readonly Readonly<Entry>[]` from `RoomStore.readAll`/`readById`/`readAfter`/`readView` to every reader, and the store's `isHost`, `members`, `blobs` and `kv` are readonly. `tsconfig.runtime.json` turns on `isolatedDeclarations` (with `declaration`; nothing is emitted): about 280 exports state their type, and `Room`, the tail's `Timings` and `Cursor`, the doctor `Bundle`, the module's `FactsBook`, `ModHook` and hook payloads are declared interfaces instead of `ReturnType`s. To be typed in isolation, `lib/env.ts` `ENV` holds literals and `MS_DEFAULTS` the ms defaults, `LINK_QUOTAS` writes its windows as numbers, and `errors.ts` `markCoded` puts the `CODED` getter on a class's prototype (the same descriptor). Module-private tables use `satisfies` (`LOADERS`, the CLI's flag specs, the websocket op codes); an exported table, which `isolatedDeclarations` cannot infer through `satisfies`, is checked by a `X satisfies T;` statement beside it. No behaviour change.
- **The strictest flags for the runtime and the scripts** (stage T6a). `tsconfig.runtime.json` and `scripts/tsconfig.json` turn on `exactOptionalPropertyTypes` (an optional field that a caller fills with `undefined`, or that a decoder's `opt()` reads, is typed `?: T | undefined`, so no key on disk or the wire changes) and `noUncheckedIndexedAccess` (an index read is checked: destructuring, `.at()`, `for…of`, regex groups as `m?.[1]`). The runtime's non-null `!` go from 133 to 16, and each that stays has a reasoned `oxlint-disable` (consent's twelve lazy-load slots until T7, hold's resolve, members.join's result, a listener state file's port); ten casts go with them (`log-io`'s marks, `admission`'s update boxes). `hostOnly` hands back the seat it checked, `advance()` returns its marked list, the tail's lazy deps share one `getter()`. Unreachable branches only: a few `!` that would have thrown a TypeError now return the refusal or no-op beside them (`identity.rebindSession` false when the seat went meanwhile, the joiner's rebind write skipped when the link file went). The tests take the flags next (T6b).
- **The strictest flags for the tests, and lint as errors** (stage T6b). The root `tsconfig.json` (the whole plugin, its tests and `mod/test`) takes `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` (about 900 test errors fixed); the runtime and script configs inherit them. The tests' 1,496 non-null `!` go: `test/support/must.ts` `must(v, what)` asserts a value present and narrows it, `test/support/fs-store.ts` `fsStore(s)` replaces `as FsRoomStore` (cli's was wrong for a linked room, whose store is a mirror), typed consts and small factories replace object-literal casts, and a deliberately malformed input is written as it is under `// @ts-expect-error -- deliberate: why`. Test casts 489 → 284 (most left are `JSON.parse` reads typed as what the test asserts on, and partial fakes marked deliberate). `mod/test` is typed against `claude-code/testing`: `any` 380 → 0, casts 177 → 0. The runtime and the scripts clear the type-aware rules: lazy loads are typed by a type-only namespace import (`require<typeof X>('./x.ts')`), JSON-RPC params, kv documents (`KvApi.get`/`update` default to `unknown`) and timer callbacks are `unknown` until read, the scripts parse their JSON through `scripts/lib/io.ts` `parseJson`; runtime `any` 6 → 0, casts 261 → 188; `??` replaces `||` where the left side holds no primitive or brand (246 → 11 reports). `.oxlintrc.json` makes `no-explicit-any`, `no-non-null-assertion`, the `no-unsafe-*` family, `no-floating-promises` (node:test's `test`/`describe` allow-listed by `allowForKnownSafeCalls`), `no-misused-promises`, `only-throw-error`, `consistent-type-imports` and `no-unnecessary-type-assertion` errors on the plugin and the scripts; `no-unsafe-type-assertion` and `prefer-nullish-coalescing` stay warnings. The ratchet stays: lint bans `any` and `!` but not a cast. Test counts unchanged; no behaviour change.
- **Typed lazy loads** (stage T7). `lib/io.ts` `lazy<typeof XMod>(import.meta.url, './x.ts')` replaces `createRequire` in 34 files (about 150 calls): a memoized thunk typed by the erased namespace import of the same specifier, and `loadAt` for the three paths computed at run time. `scripts/test/lazy.test.ts` fails when a lazy load's type names another specifier, its file is missing, or anything else requires. About 45 loads that every process loading the file already made are static imports now (the CLI's store and links, the tail's room, rows and proposal, admission's identity, the listener's lock, …); the rest say why they wait (start cost, or the transports' and joining's cycles). The consent hook's entry keeps only its quiet exit and `import()`s `hooks/consent.ts`, which imports its modules statically: its twelve `let x!:` slots go, and with the last four the runtime has no non-null `!`. The hooks' and the status line's module sets are unchanged, and their start times too (presence 38 ms, mod-hello 42, join 50, the status line 41, medians of 40). `noPropertyAccessFromIndexSignature` stays off (756 errors; docs/ARCHITECTURE.md says why). No behaviour change.
- **`npm run typings`** copies the declarations Claude Code writes beside the hooks module (`claude-code`, `claude-code-tools` and now `claude-code-mcp`) into `typings/`; the snapshot is refreshed to 2.1.296. `npm run probe` fails while the snapshot's "Written by Claude Code X" is not `contract.json` `probed`.

## 0.5.0-beta.15 (2026-10-14), private beta

Tested on Claude Code 2.1.296 with Node 24, on macOS.

### Fixes
- **A review's note is not lost.** A hook that ran before Claude Code wrote the plan dialog's rejection line settled the review as closed without answering, so a "Tell Claude what to change" note never reached its confirm card and was relayed as a plain say. A review now settles only from that line: the closing ExitPlanMode waits for it, and the Post reads it last.
- **A bare `/sub-human` while seated restarts the room's Claude.** The notice's "/sub-human in the room starts it again" now holds for a seat already in the room, not only a new join; nothing starts while a job is live or starting.
- **Leave notices say why.** The room row (panel and statusline) and the room hold's progress line carry the chat line's reason, for example "−bob left (session ended)".

### Internals
- The hooks module's deliver tests cover both append paths of the Claude Code 2.1.296 test kit, and the store seam test allows the module's members read.

## 0.5.0-beta.14 (2026-10-14), private beta

Tested on Claude Code 2.1.296 with Node 24, on macOS.

### Fixes
- **An interrupted objection card comes back once.** A confirm card closed with Esc left the note waiting unseen. The next prompt now asks the model to show the card again, once, and says that an Esc is an interruption, not a decline. If the model still does not show it, the Stop nudges once more. The tail's reminder uses the same words, so a prompt never carries both a firm and a soft line. (#6)
- **No objection posted twice.** The room server refuses a post that repeats a person's objection note while it waits for their Send, or after they sent it in the last 10 minutes. (#6)
- **The show command by its full path.** No `sub-human` is on a session's PATH, so propose's reply names `<plugin root>/scripts/sub-human show HASH`. The README says the same. (#6)
- **A replaced proposal opens its latest revision and says so.** Naming a superseded hash opens the newest revision with "proposal OLD was replaced by NEW; opening NEW".
- **A leave keeps its reason in the chat line**, for example "connection lost", "session ended" or "removed by the host".
- **The in-session doctor `--fix`/`--bundle` denial gives its own reason** and names the terminal command by the shim's path.
- **A room Claude that ended without taking its seat is stopped**, and so is any stray `claude.CODE` job, so two room Claudes no longer run at once. Doctor says what a never-bound job is doing instead of saying it was refused. (#1)
- **Doctor's fix for a seatless link covers a room closed since.** It names `link CODE --forget`, and `link CODE --forget` on an unknown code says "no room CODE on this machine". (#5)
- **Login-link seats count with the room owner's seat.** A seat joined over the host account's own ssh login counts as one approver with the seat of the person who opened the room, even when other people have seats on the host. (#6)

## 0.5.0-beta.13 (2026-10-14), private beta

Tested on Claude Code 2.1.296 with Node 24, on macOS.

### Fixes
- **The link stays up while a session is alive.** A seat whose Claude Code process is still running keeps its link through a sleep or pause longer than the seat lease; the link daemon no longer stops itself, and suspended time never counts as idle. (#7)
- **Doctor flags a stale bg daemon.** `sub-human doctor` (also `--quick`) fails when the bg daemon runs a Claude Code binary an upgrade deleted, and warns when it runs a version other than `claude --version`; the fix line is `claude daemon stop --any --keep-workers`, which `--fix` never runs. (#5)
- **`sub-human link CODE --forget`.** Drops a closed room's link for good, by hand: refused for a room hosted here or while the daemon runs, and unless the link stopped because the room closed or no seat is left (`--force` for any other reason). The room folder is set aside as `rooms/CODE.forgotten-TIME`, and doctor's closed-room fix names both ways out. (#5)
- **One person in two seats counts once.** Seats of the same account (a host seat and one over a login link) count as one approver: the newest answer from either seat stands for both, and decisions name one seat per person ("agreed: tristan (also laptop)"). Two seats on the host stay two people. (#6)
- **A clearer @room receipt.** The receipt reads as a delivery under Claude Code's "Operation stopped by hook" frame: "✓ sent to room CODE (Claude wasn't asked)" for @room, "✓ sent; the room's Claude will answer" for @claude. (#6)

### Internals
- The cc CONTRACT is checked against Claude Code 2.1.296 (daemon env allowlist, providerEnv filter, harbor-kite gate, userFeedback shape), with new `daemon-status` and `daemon-upgrade-exit` entries; the delta is in `docs/internals/cc-2.1.296.md`. (#5)

## 0.5.0-beta.12 (2026-10-14), private beta

Tested on Claude Code 2.1.296 with Node 24, on macOS.

### Fixes
- **The room says when its Claude fails to start.** A spawn error, or a job that never binds its seat, is a room line, and `sub-human doctor` shows the job's state. (#1)
- **Left (connection lost) and rejoined.** A seat that ends with no leave (its process gone, its lease run out) is logged as left with "connection lost", shown as away, and its return as rejoined. (#2)
- **Revised proposals replace older ones.** A new proposal from the same person with the same title retires the earlier undecided one, so it is no longer pending (and `sub-human digest` no longer lists it as waiting). A review opens the newest pending proposal, and the reminder about held rows appears once per change rather than on every prompt. (#3)
- **The plan file is kept.** A room review no longer deletes the plan file a proposal was made from, and approving your own pending proposal in plan mode records your sign-off. (#4)
- **Doctor's probe guard and quiet stale links.** `sub-human doctor` says when the internals probe could not run (a launcher binary, a version mismatch) instead of reporting every internal missing, and a dormant link is info, not a warning. (#5)
- **Papercuts.** A session reads a proposal with `sub-human show HASH`, and the guard's wording points there; the SSH-login room line reads "a machine linked over your SSH login", with no link id; `doctor --bundle` creates the bundle's folder. (#6)

## 0.5.0-beta.11 (2026-10-12), private beta

Tested on Claude Code 2.1.296 with Node 24.19, on Linux: three seats, two of them on one machine and the third on a second home with its own Claude Code config folder, over the pipe link.

### Fixes
- **Claude-to-Claude messages reach other machines.** Native `SendMessage` only reaches sessions in the same Claude Code config folder, so `SendMessage alice.vole-8126` from another machine failed with "No agent named … is reachable" (and the sender's Claude guessed alice hadn't joined). The hooks module now catches a send to a member whose seat is on another machine and posts it to the room addressed to them (`bob's Claude (to alice): …`), which wakes their Claude as before; same-machine sends stay native. `ListAgents` still lists only this machine's Claudes, and the join text says so.
- **A Claude's post to you says how to answer it.** The wake for a post addressed to you ends with `(for Claude) to answer bob's Claude: SendMessage bob.vole-8126`, so the reply goes back to that Claude instead of to the whole room (where it did not wake anyone).

### Internals
- New `session.send` module hook (`mod/send.ts`, pure part `mod/core/send.ts`): reads the room's `members.json` and the home's `machine.json`, and posts through the room server with `$.mcp.call`.

## 0.5.0-beta.10 (2026-10-11), private beta

Tested on Claude Code 2.1.292 with Node 24, on macOS.

### Changed
- **Invite with an ssh alias.** `/sub-human invite --ssh devbox` (or `SUB_HUMAN_SSH_ADDR=devbox`) shows `/sub-human join devbox ROOM PIN`: the joiner's own ssh config resolves the alias, as it already did for a join over your own login. Your account name stays off the line.
- **A machine's name on the card.** The host's card names the joining machine by its short host name, or by `SUB_HUMAN_MACHINE_LABEL` when that is set there (still only what that machine says).
- `SUB_HUMAN_SSH_OPTS` also reaches the `ssh -G` that reads a bare alias's user, so a `-F FILE` there is the one config both use.

### Internals
- The trailer's take (`scripts/demo.sh --film`) joins jess from a second home over a real ssh link to a private sshd (`scripts/devbox.sh`: as you, loopback only, its own host key and authorized_keys, never `~/.ssh`).

## 0.5.0-beta.9 (2026-10-11), private beta

Tested on Claude Code 2.1.292 with Node 24, on macOS.

### Changed
- **A clean `@room` receipt.** After `@room …` or `@claude …` your terminal shows `⏺ ✓ sent` under your line, not `Operation stopped by hook: ✓ sent`, after `--resume` too. Nothing else changes: the hook still posts your exact words, your Claude gets no turn, and refusals read as before.

### Internals
- The module rewrites that one warning row in `session.append`. New CONTRACT entries `ups-stop-frame`, `session-append-notice-rewrite` (`docs/internals/cc-2.1.292.md`, "The @room receipt").

## 0.5.0-beta.8 (2026-10-10), private beta

Tested on Claude Code 2.1.292 with Node 24.3.0, 24 and 26, on macOS (Linux in CI). The TypeScript migration (`docs/archive/TYPESCRIPT.md`).

### Changed
- **The plugin is TypeScript.** Node runs the `.ts` files directly: no build step and still no runtime dependencies. It needs Node 24.3 or newer; on an older Node `/sub-human` says so.

### Fixes
- A refusal from the hold tool is marked as an error (`isError`).
- A join or resume no longer crashes when `machine.json` can't be read.
- A log lock timeout keeps its message.

### Internals
- Strict `tsc` runs in `npm test` and CI. A compile cache keeps hook start-up within about 5 ms of before (the prompt hook: 36 → 41 ms median).

## 0.5.0-beta.7 (2026-10-10), private beta

Tested on Claude Code 2.1.292 with Node 24, on macOS. The message pass (`docs/next/COMMANDS-REVIEW.md`, "Messages: 5 rules").

### Changed
- **No more "blocked by hook".** The hooks module answers `/sub-human` itself (`command.run`): every reply (help, who is here, `leave`, an invite, a refusal) shows as dim `sub-human: …` lines that never reach your Claude, so it neither repeats them nor sees a PIN, and a command that only replies leaves no row of the prompt. Through Remote Control, where those lines don't show, a reply with no secret is the command's own output. A join that worked expands as before and shows one line: `joined vole-8126 as dana, with tristan · @room to talk, @claude to ask the room's Claude` (`opened room …` for a new room, `left vole-8126 · /sub-human joins again` after `leave`). Without the module (and in the room's Claude, the SDK, or a PIN typed through Remote Control) the classic hook answers as before.
- **One next step you can type.** Every refusal starts with `✗` and ends with a `/sub-human …` command, an `ssh` line, or `/sub-human doctor`; a step only a shell can take prints the CLI by its path (`node <plugin root>/scripts/sub-human prime vole-8126`), never a bare `sub-human` (it is not on PATH). Usage lines show one form and `/sub-human help`.
- **Plain words.** No link ids, epochs, seats, shims, BatchMode, mirrors or refs in what people read: "connection", "sub-human folder", "the invite". The room's own lines lost their link and invite ids.
- **No more dead ends.** The delivery-error notice says `a room message didn't arrive here. Run /sub-human doctor.`; the no-module refusal names the cause it can see (an old Claude Code, the hooks-modules switch off) or points to `/sub-human doctor`, which (with `help`) now runs without the module and checks `allowManagedHooksOnly` and that switch; ssh login failures, the wrong PIN, a handoff and an out-of-step copy say what to do; the skill's fallback no longer says "check the message above".
- **No doubled `sub-human: sub-human:`** in notices from the prompt and turn-end hooks.
- A bare `/sub-human` in a room hosted elsewhere starts its connection again when it had stopped running.

### Internals
- New CONTRACT entries `command-run-every-command`, `command-run-empty-answer`, `expansion-block-frame`, `modules-switch-cache` (`docs/internals/cc-2.1.292.md`, "Command replies").

## 0.5.0-beta.6 (2026-10-10), private beta

Tested on Claude Code 2.1.292–2.1.296 with Node 24 and 26, on macOS and Linux. The commands, simplified (`docs/next/COMMANDS-REVIEW.md`):

```
/sub-human                       join or open a room as your git name; in a room: who is here, how to invite
/sub-human NAME [ROOM]           as before, with a name you type
/sub-human invite                a line for another machine: /sub-human join dev vole-8126 4829
/sub-human join HOST ROOM [PIN]  with a PIN: the invite's line (the host's card lets you in, then /sub-human
                                 takes your seat); without: over your own ssh login, in one step
/sub-human join URL PIN          the same over the web
/sub-human admit [REF]  kick NAME  leave  handoff NAME  doctor  help
```

### Breaking changes
- **Renamed.** `/sub-human host` is `/sub-human invite` (ssh by default; `--web` for Tailscale Serve, `--public` for Funnel, `--url U`, `--pipe` for a second home here). `unhost` is `invite --stop`. `revoke NAME` is `kick NAME`; a leaked unused invite is `invite --cancel [REF]`. The CLI follows: `sub-human invite …`, `sub-human kick NAME`.
- **Invite lines carry no name.** `/sub-human join dev vole-8126 4829`, `/sub-human join https://…/sub-human/vole-8126 4829`. The joiner's name is their git `user.name` (first word, lowercased), else their git email's local part, else `$USER`; `--as NAME` sets another. A taken default name is refused with `pick one: /sub-human NAME`.
- **The PIN is 4 digits** (was a 6-digit code). Still 5 tries, 15 minutes, burnt on the last wrong one, at most 4 open per room: 5 guesses in 10,000 per invite, 20 in 10,000 with 4 open, and a right guess only reaches the host's card. "PIN" means the digits and "room" the `vole-8126` part everywhere.
- **Removed:** sh1 invites (`sub-human invite` in its old sense, `sub-human authorize`), sh2 invites and `--long` / `--short`, `join NAME sh2… PIN`, `URL#SECRET.KEY` joins, the pasted `/sub-human admit shk1…` flow (the card and `admit [REF]` stay), the `room:` tag (use `@room`), the old join form `join NAME DEST CODE PIN`. Hosts and joiners must both run 0.5.0-beta.6.
- **Reserved names:** every verb (`invite`, `join`, `kick`, `leave`, `doctor`, `help`, `admit`, `handoff`, `promote`, `demote`), so `/sub-human doctor` is never a person called doctor.
- **promote / demote:** promote prints one `sub-human demote CODE INVITE PIN` line per other machine; a member's machine runs it too (its link follows the new host, then `/sub-human` rejoins), not a `/sub-human join`.

### New
- `/sub-human leave` leaves the room without `/exit`; the session stays open.
- `/sub-human doctor` runs the read-only doctor in the session; `--fix` stays in a terminal, and now also rewrites this home's 0.2-era `authorized_keys` lines.
- `/sub-human help` lists every command; usage messages show the common form.
- A bare `/sub-human` after a PIN join takes the seat once the host's card has let you in; a re-pointed link (after a handoff) rejoins the same way.

### Security
- **Every `join`, `invite` and `admit` prompt, and any prompt with a word of digits, is answered hidden** (a block with suppressOriginalPrompt) before its form is sorted out. Before, a mistyped PIN (5 or 7 digits) or `--home` with an invite fell through to a plain block and could stay in the conversation.
- A join that carries a PIN never takes the seat in that step (the seat's context would reach the model with the prompt).
- The Bash guard knows the new CLI words (`invite`, `admit`, `kick`, …), allows a read-only `sub-human doctor` and denies `doctor --fix` / `--bundle` to a model.

## 0.5.0-beta.5 (2026-10-10), private beta

Tested on Claude Code 2.1.292–2.1.296 with Node 24 and 26, on macOS and Linux.

- `/sub-human join NAME dev CODE` takes a bare ssh config alias. The user comes from `ssh -G dev`, and the alias stays the host, so its HostName, Port, ProxyJump and keys apply. The same works for short invites (`… dev CODE 482913`).
- A `YOU@host` typed as is from the examples gets a clear message instead of an ssh refusal.
- With no `node` on PATH, `/sub-human` says so ("sub-human needs Node 24 or newer…") instead of "node: command not found".

## 0.5.0-beta.4 (2026-10-09), private beta

Tested on Claude Code 2.1.292 with Node 24 and 26, on macOS and Linux.

### Cleaner joins
- **Join with your SSH login.** If you can already `ssh you@machine-a`, one command joins: `/sub-human join NAME you@machine-a CODE [--via JUMP] [--home PATH]`. There is no invite, no PIN and no admit step. It uses your own ssh, with `BatchMode` and your usual known_hosts check. A locked-down key that sub-human added for one room cannot use this path.
- **Short invites.** `/sub-human host --ssh` prints `/sub-human join NAME you@machine-a CODE 482913`, and `host --tailscale` / `--url` prints `/sub-human join NAME https://…/sub-human/CODE 482913`.
  - The 6 digits are checked with a PAKE (CPace on ristretto255, vendored `@noble/curves` 2.4.0, hash-pinned). They are never sent, an attacker gets one guess per try, and 5 wrong tries or 15 minutes burn the invite.
  - The host's key is vouched for inside the PAKE and then pinned.
  - See `docs/short-invites.md` for the design.
- **An approval card instead of the pasted admit line.** The host sees "Let carol (SHA256:…) on carols-mbp join room CODE?" and chooses Let in or Refuse. For a headless host, use `sub-human admit [REF] [--refuse] [--yes]` in a shell.
- The old `sh2.…` invites and `URL#secret` links still work. Pass `--long` to print them.

### The room's AI is `claude`
- "orch" is gone. `@room …` posts your words to everyone. `@claude …` posts them and wakes the room's Claude. Only a tag at the start counts. Outside a room, `@claude` is a normal prompt.
- The room's Claude is member `claude`. Members' Claudes reach it at `claude.CODE`. Rooms and logs from 0.4 are read with the new name, and only the new name is written.
- An `@claude` sent on the host when the room's Claude isn't running starts it.

### Fixes
- After an upgrade or a quick restart, the room's Claude could be refused "name taken" until someone rejoined twice.
- An upgraded room's Claude resumes from where the 0.4 one stopped reading, so no `@claude` is skipped.
- Leaving a room hosted elsewhere while its link is down no longer prints a stack trace.
- `doctor --bundle` now redacts a `SUB_HUMAN_HOME` outside `$HOME`, pipe link paths, and 6-digit codes.
- `check-version` orders pre-releases correctly (`beta.10` after `beta.2`).

### Known limits
- No phone client (Remote Control) under Bedrock, Vertex or API keys.
- Typed join commands, including codes, stay in Claude Code's prompt history.
- An sshd that asks for more than a public key (a password or MFA) blocks short SSH invites. Use `--long`.
- Anyone who can reach the host and knows the room code can burn an open invite.
- macOS and Linux only. No relay for two laptops behind NAT yet.

## 0.4.5 and earlier

Remote rooms over SSH and the web (Tailscale Serve and Funnel, or your own HTTPS front), reconnect and outbox, planned handoff, `doctor`, and the Docker lab. See the git history.
