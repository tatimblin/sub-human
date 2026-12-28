# sub-human

**Subagents, but for humans.** A Claude Code plugin for people who work together, each with their own Claude.

[![CI](https://github.com/tatimblin/sub-human/actions/workflows/ci.yml/badge.svg)](https://github.com/tatimblin/sub-human/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftatimblin%2Fsub-human%2Fmaster%2Fplugin%2Fsub-human%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=blue)

<picture>
  <source srcset="docs/media/sub-human-readme-loop.avif" type="image/avif">
  <img src="docs/media/sub-human-readme-loop.gif" alt="Two Claude Code sessions in one room: tristan types /room, jess's session joins, and their Claudes message each other" width="800">
</picture>

Everyone keeps their own terminal, repo, login and Claude. sub-human keeps each of you, and each of your Claudes, up
to date with what the others' sessions learn, decide and change, as it happens, without anyone writing a status update
or copying between chats.

It needs Claude Code 2.1.330 or newer (`claude update` gets it) and Node 22.18+ or 24.3+:

```
/plugin marketplace add tatimblin/sub-human
/plugin install sub-human@sub-human
```

### Try it on your own

You need two terminals in the same project.

1. In the first, start `claude` and type `/room`. It opens a room, with you in it under your git name.
2. In the second, start `claude` and type `/room demo`. You're now two people: you, and `demo`.
3. Tell the second Claude: `For this session, the staging server listens on port 4015.`
4. Ask the first one: `Ask demo's Claude which port the staging server listens on.`

The second Claude wakes and answers, and the first one tells you. Nobody copied anything between the two. Type
`/room leave` in both when you're done.

The name in step 2 matters: two sessions under one name count as one person, and see nothing from each other.

### With other people

Type `/room` in each person's session. The plugin's [README](plugin/sub-human/README.md) has the rest:
commands, inviting someone from another machine over Tailscale, ssh or iroh, plans, tasks, what is shared and what never is.

## Why

Claude Code is great with one person and many agents. But most software is built by a few people, and when each of us
has a Claude, the people and the Claudes still coordinate by copying and pasting between chats.

**How it differs** from other ways to share Claude Code:

- **Not one shared session.** Nobody types into someone else's Claude.
- **Not a context export.** The work is shared live, as it happens, and your Claude gets only what bears on your work.
- **Not another chat.** Nobody writes updates; the work itself is the update.
- **Only you can agree for you.** No Claude agrees to a plan for its person.
- **No server.** A room lives on the machine that opened it; others reach it over Tailscale, ssh or iroh. No telemetry.

## More

- [docs/PRD.md](docs/PRD.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/TESTING.md](docs/TESTING.md): the
  design, and how it is tested.
- [CHANGELOG.md](CHANGELOG.md). 1.0.0 is a rebuild of the 0.8 proof of concept; 0.8 rooms are not carried over.
- [SECURITY.md](SECURITY.md): the threat model, and how to report a vulnerability.
- [CONTRIBUTING.md](CONTRIBUTING.md).

MIT licensed. See [LICENSE](LICENSE).
