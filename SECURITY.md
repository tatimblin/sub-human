# Security

## Reporting a vulnerability

Please report it privately through GitHub: **Security → Report a vulnerability** on this repository
(https://github.com/tatimblin/sub-human/security/advisories/new). Don't open a public issue for it. You'll get a
reply within a few days. sub-human is a one-person project, so there is no bounty, but you will be credited in the
fix's release notes if you want to be.

## Threat model

The threat is **outsiders**: someone who isn't in a room reading it, writing to it, or impersonating its host. Inside
a room, members and their Claudes are trusted collaborators.

- **Admission.** `/room invite`, or **Invite someone** in the row above the prompt, makes one line holding a one-time
  secret (128 bits) and the host's public key; an iroh one is shorter (below). The line works once, and expires after
  a day. It is for whoever has it: the card shows the name the joiner gave, and the host decides. `/room invite NAME`
  adds a warning to the card when the joiner's name is another one; it doesn't stop them. The secret travels only
  inside an encrypted channel keyed to the host's key, so it never reaches anyone but the real host, and the proof of
  it is compared in constant time. The host's records (`host.json`, readable by its owner only) keep each open
  invite's MAC key, which is derived from the secret and admits as the line does until the line is used or expires (an
  expired one's is kept 30 days, only to tell whoever types it that it expired). A dial that carries neither a known
  machine key nor proof of an open invite is refused before any record, card or state change. Nobody is let in without
  the host's **Let in** on a card that shows the joiner's name, machine and a check string both people compare. A
  second use of a line, even at the same moment as the first, refuses both dials and alerts the host.
- **Short lines.** An iroh invite is the room's code and 26 characters: a 65-bit one-time secret and a 65-bit fingerprint
  of the host. No outside expert has reviewed this design yet. The secret, through scrypt, gives the key of an iroh endpoint made for that line, where the host answers
  with its public key and its endpoint id; the joiner goes on only if they match the fingerprint, before sending anything.
  - **Posing as the host** takes more than the line. The endpoint's key comes from the line, so whoever saw it can answer
    there too, but they would need a key of their own with the same fingerprint: about 2^65 guesses at 0.1 s and 32 MB
    each, none of which can start before the line exists, since the secret salts it. Showing the real host's card fails
    at the channel, which needs the real host's key.
  - **Someone who has the line can stop it working,** by answering in the host's place. The joiner is refused and told
    whoever answered is not the host. All they learn is that someone tried it and from which address; the host sends a
    new line.
  - **Someone who has the line can use it first,** as with any invite. **Let in**, the check string and the refusal of a
    second use are what stand in the way.
  - An iroh relay or the discovery service sees the one-time endpoint's id and addresses, as it does the host's own.
- **The channel.** Every connection, over iroh, Tailscale (Funnel or Serve) or ssh, runs Noise XK
  (`Noise_XK_25519_ChaChaPoly_SHA256`, on `node:crypto`, checked against the published test vectors in CI). Each
  joining machine proves a key of its own; that key is its access, and `/room kick NAME` ends it for good.
- **Behind Funnel.** Each connection's real source comes from a PROXY v2 header and is limited per source (an IPv6
  source per /64) and in all, with room kept for ssh connections, which have a cap of their own; writes, messages
  and resubscribes are rate-limited per machine.
- **Over iroh.** A joined machine reaches the host by its iroh endpoint id, derived from its machine key, so it stays the
  same across restarts. The connection is iroh's QUIC (TLS 1.3 to that id) with Noise XK inside, so a relay carries only
  ciphertext. What is visible to others:
  - **n0's public relays** (run by iroh's makers, for "development and hobby use only", rate-limited, with no uptime
    promise) see both machines' IP addresses, both endpoint ids, and when and how much each sends. A connection's first
    packets can go through one; many then go direct. In testing, a home Mac and a laptop on a phone hotspot went
    direct after the invite's dial, and two cloud runners stayed on the relay.
  - **n0's discovery service** publishes each endpoint's current addresses under its id: its public IP, and the LAN,
    Tailscale and IPv6 addresses of its interfaces. Anyone holding an iroh line, or a joiner's id, can look those up.
  - The host takes iroh connections from its first iroh invite on. sub-human stops taking them when it next stops with no
    invite open and no machine let in, and takes them again on start only if one was; cancelling a line, or its
    expiring, ends the line but not that. Connections that haven't sent anything yet are capped on their own.
    A direct connection is capped by its address, as Funnel's are. A relayed one shows only its endpoint id, which
    costs nothing to change, so the host's total cap is what holds there.
  - **The binary.** iroh's native binding is not shipped with the plugin. The first iroh invite or join fetches it
    from the npm registry (`@number0/iroh-PLATFORM`, about 6 MB), checks the package against its sha512 and the
    binding against its sha256, both pinned in `net/pathways/iroh.ts`, and keeps it in the home. The binding's hash is
    checked again each time it loads; one that doesn't match is refused.
- **The log.** A room's history is append-only and hash-chained, with the host authoritative: a machine's copy that
  stops chaining is discarded and synced again from the host. The host checks that each write comes from the member
  the machine that sent it was let in as, refuses the kinds only it may write, and takes no system entry from another
  machine but that member's own joined and left. A machine hosting a room never takes a line for a room of the same
  code.
- **Secrets.** Nothing that matches a curated secret-pattern list (from gitleaks), in an update, a message between
  Claudes, a plan or a task, no `.env`-style or key file, no file the repo's top-level `.gitignore` ignores and no file outside the repo is shared. Invite secrets are never written to the room's history or the
  host's records.
- **Permissions.** No hook ever answers a permission check with allow; every permission decision stays the person's.

**What sub-human does not try to stop.** A member's own Claude acting for its person. Attribution (a person or their
Claude) is honest labelling, not a security boundary. Text planted in a repo can reach a colleague's Claude through
your Claude's messages; framing it as a colleague's request, showing the person anything that would wake their Claude
and carries a command or URL (a Claude's message or a person's line alike) instead of handing it to their Claude, and
an hourly wake budget limit what it can do, but don't make it impossible. A colleague's text reaches your terminal and
your Claude as one line or a marked block, with escape sequences, bidi overrides and forged labels taken out. The host holds the room's history and applies every write, so everyone who joins trusts the host. An
invite line sits in the transcript of the session it was typed in; it is single-use and expires after a day for that
reason. A day is a long time for a line to be out: someone who gets hold of an unused one can knock with it until then
(it was 15 minutes before 1.0.28). They still can't get in without the host's **Let in**, so compare the check string
before you answer. The address a public invite names stays reachable through Tailscale Funnel until sub-human next
stops with no invite open and no machine let in; for a line that expires while sub-human isn't running, that is the end
of its next run.

## Privacy

sub-human has **no server and no telemetry**. Nothing is sent to the author. A room's data is stored on the host's
machine and on each joined machine's copy of the room, under `~/.sub-human` (owner-only files), and travels only over
the connections you set up (Tailscale, ssh or iroh). Invites go through iroh unless you choose
`--public`, `--tailnet` or `--ssh` (or another **Invite through** setting), so by default a third party is involved:
n0's relays and discovery service see the addresses and timing listed above, never the content. Messages between two Claudes are delivered only
to the recipient and never written to the room's history.
