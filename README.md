# agent-kanban

A kanban board for coding agents, run in the terminal. Agents find, claim and finish work through MCP or the CLI. Everything lives in one local SQLite database, with no server and no account. The command is `kb`.

> **Status: in development, not usable yet.** Milestone M1 (the core store) is in progress. The database schema, migrations, schema version check and SQL queries are in place and tested. The `kb` command prints only its version so far.

## Why

Coding agents that work on the same project need a shared place to find work, say what they're doing, and record what depends on what. The current options don't fit:

- **Hosted trackers** (Jira, Linear, GitHub Projects) need network access, accounts and API tokens, and keep your data on someone else's server.
- **A TODO file** has no structure. Two agents can pick the same task, and nothing tracks dependencies.
- **Neither** gives agents a safe way to say "I'm on this", or a way to notice when an agent has gone quiet.

## Goals

1. **Agents work without a person in the loop.** They find, claim, update and finish work through a small set of MCP and CLI tools.
2. **Claims are atomic.** When agents race for a ticket, exactly one wins. The rules for when a claim may be released are set by whoever runs the agents. `kb` provides claim, release and force-release, and records who held each claim.
3. **Abandoned work shows up and can be recovered.** Old claims are flagged stale, and any claim can be force-released.
4. **One central store.** Every board on a machine lives in one SQLite database, outside the project repos. Nothing about a ticket is kept anywhere else.
5. **People stay in the loop.** A person can edit a ticket in their own editor by exporting it to markdown and importing it back.
6. **It stays light.** A single executable, no server, no account, one machine.

Not planned: multi-machine sync, keeping the board in a git repo, a web or desktop UI, user accounts or permissions, time tracking or sprints, syncing with other trackers, and notifications.

## Features

All features below are planned for v1 unless marked otherwise. See [Milestones](#milestones) for progress.

### Boards and columns

- Create a board from a name. Its ID comes from the initials plus a number (`My Web App` → `MWA1`), and an ID is never reused.
- New boards get default columns: Backlog, Todo, In Progress, Review and Done.
- Add, rename, reorder and remove columns. A column can be flagged `done` (finished work) and `auto_release` (moving a ticket in releases its claim).
- Pick the board with `--board` or `KB_BOARD`. With only one board in the store, you can leave it out.

### Tickets

- IDs like `MWA1-12`, given out in order and never reused.
- A title, a markdown description, a column, a rank within the column, tags and links.
- Move a ticket between columns, or reorder it within one.
- Archive a ticket to hide it while keeping its history. Purge it to delete it for good, which asks for confirmation first.
- Edit a ticket in your own editor:
  - `kb ticket export` writes the ticket as markdown with YAML frontmatter.
  - `kb ticket update --from` reads it back. It refuses to overwrite a change someone else made while you were editing.
  - `kb ticket template` and `kb ticket create --from` start a new ticket from a file.

### Tags and links

- Free-form, lowercase tags, separate for each board. Delete a tag from a board, optionally replacing it on every ticket that has it.
- Relationship types with an inverse. One comes by default: blocks / is-blocked-by.

### Claims

- Claiming is atomic, and re-claiming your own ticket restarts its clock.
- A claim never expires. Once it's older than a set threshold (30 minutes by default), it's flagged stale.
- Release a claim, force-release one ticket's claim, or release every claim on a board.
- Every claim change is kept in an append-only claim log.

### Finding work

- List tickets filtered by column, tag, claim state, staleness or relationship, one page at a time.

### Interfaces

- **MCP server over stdio.** The main way in for agents: list, get, create, update, move, claim, release, link, unlink, plus tools for boards, columns, deleting tags and claim history.
- **CLI.** Has every MCP tool, plus admin commands for boards, columns, tags and relationship types. It prints readable text in a terminal, and JSON when piped or with `--json`.
- **Stable error codes.** Every failure has a code, and each code has its own CLI exit code, so scripts and agents can tell errors apart.

### Integrity

- Several processes can write at once without corrupting the database or losing an update. It runs SQLite in WAL mode, and every write is a transaction.
- The database records its schema version. A mismatch stops every command instead of guessing.
- `kb migrate` upgrades the database, after making a safety copy. It's specified now and will be built when a second schema version exists.

## Planned commands

None of these work yet; the `kb` command only prints its version so far. This is the planned surface, from the [CLI RFC](https://github.com/hermanetlay/herman-center/blob/main/docs/agent-kanban/rfc/RFC-0005-cli-adapter.md). Most commands take `--board <id>` (or `KB_BOARD`), and claim commands need `--as <name>` (or `KB_AGENT`).

```
kb mcp                              start the MCP server on stdio
kb --version                        app, contract, schema and SQLite versions

# Boards
kb board create <name>
kb board list
kb board rename <board> <name>
kb board delete <board> [--yes]
kb board set-stale-threshold <board> <minutes>
kb board release-claims --board <id>

# Columns (per board)
kb column add | rename | remove | reorder
kb column set-flags <column> --auto-release true|false

# Relationship types
kb reltype list | add | remove

# Tickets
kb ticket list [--archived] [--limit <n> | --all] [--cursor <c>]
kb ticket get <id>
kb ticket create --title ... [--body ...] [--column ...] [--tag ...] [--link <type>:<id>]
kb ticket update <id>
kb ticket move <id>
kb ticket claim <id>
kb ticket release <id>
kb ticket link <from> <type> <to>
kb ticket unlink <from> <type> <to>
kb ticket stale
kb ticket history <id>
kb ticket archive <id>
kb ticket purge <id> [--yes]

# Markdown round trip
kb ticket export <id> [--to <file>] [--force]
kb ticket template [--board <id>] [--to <file>] [--force]
kb ticket create --from <file|-> [--before <id> | --after <id>]
kb ticket update <id> --from <file|-> [--force]

# Tags
kb tag list
kb tag delete <tag> [--replace-with <tag>]   also renames or merges

# Maintenance
kb migrate                          specified, built when a second schema version exists
```

Shared flags: `--json` on every command (JSON is also the output when piped), `--board` on commands for a whole board, and `--as` on claim commands. A command refuses a flag it has no use for. Environment: `KB_BOARD`, `KB_AGENT`, `KB_HOME`, `NO_COLOR`.

## Milestones

| Milestone            | Scope                                                                                                         | Status      |
| -------------------- | ------------------------------------------------------------------------------------------------------------- | ----------- |
| **M1: Core store**   | Central store, boards, the SQLite schema and its version check, links, transactional writes                   | In progress |
| **M2: Claims**       | Claims, staleness, re-claim, release, force-release, claim log                                                | Planned     |
| **M3: Queries**      | Filters, markdown export, import and template                                                                 | Planned     |
| **M4: MCP**          | The MCP server. **First version agents can use.**                                                             | Planned     |
| **M5: CLI**          | The full CLI, including admin commands                                                                        | Planned     |
| **M7: Release (v1)** | Single executables for macOS arm64 (signed and notarized) and Linux x64, the npm package for developers, docs | Planned     |

## Develop

Needs Bun 1.4.5. The stack and its pinned versions are in [STACK.md](./STACK.md).

```sh
bun install
bun run sqlite:build   # build the pinned SQLite into .dev/lib (used by tests and bun run kb)
bun run typecheck
bun run lint           # Biome, plus reylo checks of the SQL queries
bun test
bun run test:oracles   # design rules checked on generated tickets and files (see AGENTS.md)
bun run db:generate    # regenerate typed queries after changing a .sql file
bun run build          # dist/kb, a single executable
bun run kb             # run from source (prints the version for now)
```

## Layout

```
src/core/              Effect services: store, migrations, schema version, errors
src/client/            The KanbanClient interface and the contract every adapter uses
src/queries/           SQL query files and the typed code generated from them
src/adapters/cli/      CLI
src/adapters/mcp/      MCP server
migrations/            Database migrations
test/                  Tests
```
