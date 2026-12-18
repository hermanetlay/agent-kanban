# agent-kanban

Agent-friendly kanban board for the terminal. The command is `kb`.

Status: bootstrap only. The app prints its version and nothing else yet.

## Design

The design lives in the `herman-center` repo under `docs/agent-kanban/`:

- PRD-MVP (`prd/PRD-MVP.md`)
- RFC-0001 Architecture, with Addendum A (remote access) and Addendum B (backup and export)
- RFC-0002 Data and migrations
- RFC-0003 Core services
- RFC-0004 Client and contract
- RFC-0005 CLI adapter
- RFC-0006 MCP adapter
- RFC-0007 TUI adapter

The stack and its versions are in [STACK.md](./STACK.md).

## Develop

Needs Bun 1.4.5.

```
bun install
bun run typecheck
bun test
bun run build     # dist/kb, a single executable
bun run kb        # prints the version
```

## Layout

```
src/core/              Effect services (RFC-0003)
src/client/            KanbanClient and contract (RFC-0004)
src/adapters/cli/      CLI (RFC-0005)
src/adapters/mcp/      MCP server (RFC-0006)
src/adapters/tui/      TUI (RFC-0007)
```
