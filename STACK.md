# Stack

Taken from the design docs (PRD-MVP and RFC-0001 to RFC-0007 with Addenda A and B), not from memory.
Versions are the ones installed and pinned in `package.json` and `bun.lock`, checked with `npm view` on 2026-12-18.
RFC paths are in `docs/agent-kanban/` of the `herman-center` repo.

## Runtime and language

| Item | Version | Why | Called for by |
|---|---|---|---|
| Bun | 1.4.5 | Runtime, package manager, test runner, bundler. The app runs on Bun only (`bun:sqlite`). | PRD NFR1; RFC-0001 §1, §4; RFC-0002 §10 (spike ran 1.4.5) |
| TypeScript | 7.1.2 (dev) | Language. Typecheck with `tsc --noEmit`. | RFC-0001 §1; RFC-0002 §8 (mentions TS 7.1) |
| `@types/bun` | 1.4.5 (dev) | Types for `bun:*`, matches the runtime. | RFC-0002 §7 |

## Libraries

| Package | Version | Used for | Called for by |
|---|---|---|---|
| `effect` | 4.2.1 | Core services, Schema, layers. Includes `effect/ai` (McpServer, Tool, Toolkit, McpTest), `effect/rpc` (RpcGroup, Rpc.make, RpcTest, OpenRpc) and `effect/cli`. All three module paths exist in 4.2.1. | RFC-0001 §1, §2; RFC-0003 §2, §6; RFC-0004 §3, §6; RFC-0005 §1; RFC-0006 §1, §5 |
| `@effect/platform-bun` | 4.2.1 | `BunRuntime`, `BunServices` (FileSystem, Path), `BunStdio` for the MCP transport. | RFC-0003 §6; RFC-0005 §8; RFC-0006 §5 |
| `@effect/sql-sqlite-bun` | 4.2.1 | SQLite client on `bun:sqlite`, and `SqliteMigrator`. Its SQL client and migrator modules are marked unstable. | RFC-0001 §9; RFC-0002 §6; RFC-0003 §6 |
| `ink` | 8.0.0 | TUI (React for the terminal). Recommended over OpenTUI. | RFC-0007 §2 |
| `react` | 19.3.1 | Ink peer dependency (needs >= 19.3.0). | RFC-0007 §2 |
| `@types/react` | 19.3.4 (dev) | Ink peer dependency. | RFC-0007 §2 |
| `reylo` | 0.12.0 (dev, pin exactly) | Generates typed TypeScript from the `.sql` query files. Pre-1.0, so read the changelog before upgrading. Used through `effect(...)` from `reylo/effect`, never `.run()`. | RFC-0002 §8 |

## Tools and system dependencies

| Item | Version | Why | Called for by |
|---|---|---|---|
| `bun test` | built into Bun 1.4.5 | Test runner. `TestClock` works under it. | RFC-0003 §7; RFC-0002 §10 |
| `bun build --compile` | built into Bun 1.4.5 | One executable per platform (about 87 MB). | PRD NFR1, M7; RFC-0002 §10 |
| SQLite library, pinned | 3.54.1 in the RFC ("to be confirmed when the build is set up"); minimum 3.37 | We ship our own, built from the amalgamation with `SQLITE_DQS=0` and extension loading off, embedded in the executable and loaded with `Database.setCustomSQLite`. Recorded in `sqlite.version` (not created yet). The machine's system SQLite is 3.54.0. | RFC-0002 §7 |
| Node | 24 or later | Only because `reylo` declares `engines.node >= 24`. The app does not run on Node. Installed here: 26.13.1. | RFC-0002 §8 (via the reylo package) |
| `gh` | any | Repo creation. Not needed to develop. | none |
| macOS arm64 | Darwin | The only platform the spike verified. | RFC-0001 §9; RFC-0002 §10 |

## Open

| Open item | Left open by |
|---|---|
| Whether `effect/rpc` (`RpcGroup`) works as the local, no-network client. First build task. Fallback: a plain service interface with the same Schemas. | RFC-0004 §3, §10 |
| Whether `OpenRpc` output is good enough to publish as the contract. | RFC-0004 §6, §10 |
| Whether `Schema.toJsonSchemaDocument` works for the generated `contract/` files (exists in 4.2.1, unverified in use). | RFC-0004 §6 |
| Whether reylo works on `@effect/sql-sqlite-bun` inside `Db.write` and in the compiled executable, keeps the SQLite error code, types `RETURNING`, recursive queries and `STRICT`, and gives stable output. Fallback: inline Effect SQL templates. The reylo package also lists `slonik` as a peer dependency, which the RFC does not mention. | RFC-0002 §8; RFC-0003 §8 |
| The exact pinned SQLite version, and building the library per platform. | RFC-0002 §7 |
| Final platform list (darwin arm64 and x64, linux x64 and arm64, windows x64 are the candidates). Signing and notarizing on macOS, Linux and Windows are untested. | RFC-0002 §7, §11; PRD M7 |
| `kb migrate` engine (`SqliteMigrator` with bundled files, or our own loop). Not built in the first release. | RFC-0002 §6, §11 |
| Migration files with trigger bodies need a smarter statement splitter than "split on `;`". | RFC-0002 §6 |
| OpenTUI 0.9.19 (`@opentui/core`) as a fallback TUI library if Ink is too slow on 1,000 tickets. Not installed. Resizing, long sessions, a real editor and Windows are untested for both. | RFC-0007 §2, §9 |
| Whether `effect/ai` `McpServer` has an HTTP layer for `kb serve`, and whether it runs in a compiled executable. Fallback: the official MCP TypeScript SDK for the transport only. | Addendum A; RFC-0006 §7; RFC-0001 §8 |
| Online backup: `bun:sqlite` has no backup method in 1.4.5. `VACUUM INTO` is the plan. Recheck on any Bun upgrade. | RFC-0001 §9; Addendum B |
| Linter and formatter. Addendum A needs "a lint rule or a test" that the CLI imports only `KanbanClient`. No tool is named, so none is installed. | Addendum A (testing); not chosen in any RFC |
| Shell completions. | RFC-0005 §10 |
