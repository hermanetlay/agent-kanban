// Column tools (Phase 3, lane A2).

import { Effect } from "effect";
import { operations } from "../../../client/operations.ts";
import { boardOf } from "../env.ts";
import { columnToolSummary } from "../summary.ts";
import { defineTool, type ToolDef } from "../tool.ts";

export const addColumn = defineTool({
  name: "add_column",
  description:
    "Add a column to a board and return it. Use `position` to choose where it sits (0 is first) and `auto_release` to release a ticket's claim when it is moved into the column.",
  input: operations.addColumn.input,
  run: (args, ctx) => {
    const board = boardOf(args, ctx.env);
    return ctx.use((client) =>
      client.addColumn({
        name: args.name,
        ...(args.position !== undefined ? { position: args.position } : {}),
        ...(args.auto_release !== undefined
          ? { auto_release: args.auto_release }
          : {}),
        ...(board !== undefined ? { board } : {}),
      }),
    );
  },
  summary: columnToolSummary,
});

export const renameColumn = defineTool({
  name: "rename_column",
  description:
    "Rename a column on a board. A column keeps its ID when renamed, so tickets and links stay attached to it.",
  input: operations.renameColumn.input,
  run: (args, ctx) => {
    const board = boardOf(args, ctx.env);
    return ctx.use((client) =>
      client.renameColumn({
        column: args.column,
        name: args.name,
        ...(board !== undefined ? { board } : {}),
      }),
    );
  },
  summary: columnToolSummary,
});

export const reorderColumn = defineTool({
  name: "reorder_column",
  description:
    "Reorder a column on a board by giving exactly one of `before`, `after` (column IDs) or `position` (0 is first). Reordering changes only the column order and moves no tickets.",
  input: operations.reorderColumn.input,
  run: (args, ctx) => {
    const board = boardOf(args, ctx.env);
    return ctx
      .use((client) =>
        client.reorderColumn({
          column: args.column,
          ...(args.before !== undefined ? { before: args.before } : {}),
          ...(args.after !== undefined ? { after: args.after } : {}),
          ...(args.position !== undefined ? { position: args.position } : {}),
          ...(board !== undefined ? { board } : {}),
        }),
      )
      .pipe(
        Effect.map((columns) => {
          const moved = columns.find((c) => c.id === args.column);
          return moved ?? (columns[0] as (typeof columns)[number]);
        }),
      );
  },
  summary: columnToolSummary,
});

export const setColumnFlags = defineTool({
  name: "set_column_flags",
  description:
    "Set the `auto_release` flag of a column on a board. When `auto_release` is true, a move into the column releases the ticket's claim.",
  input: operations.setColumnFlags.input,
  run: (args, ctx) => {
    const board = boardOf(args, ctx.env);
    return ctx.use((client) =>
      client.setColumnFlags({
        column: args.column,
        ...(args.auto_release !== undefined
          ? { auto_release: args.auto_release }
          : {}),
        ...(board !== undefined ? { board } : {}),
      }),
    );
  },
  summary: columnToolSummary,
});

// biome-ignore lint/suspicious/noExplicitAny: one array of tools with different input types
export const columnTools: ToolDef<any>[] = [
  addColumn,
  renameColumn,
  reorderColumn,
  setColumnFlags,
];
