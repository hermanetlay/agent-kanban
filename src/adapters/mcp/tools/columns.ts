// Column tools (Phase 3, lane A2).
import { Effect, Schema } from "effect";
import { boardOf } from "../env.ts";
import { columnToolSummary } from "../summary.ts";
import { defineTool, type ToolDef } from "../tool.ts";

const addColumnInput = Schema.Struct({
  name: Schema.String,
  position: Schema.optional(Schema.Number),
  auto_release: Schema.optional(Schema.Boolean),
  board: Schema.optional(Schema.String),
});

export const addColumn = defineTool({
  name: "add_column",
  description:
    "Add a column to a board and return it. Use `position` to choose where it sits (0 is first) and `auto_release` to release a ticket's claim when it is moved into the column.",
  input: addColumnInput,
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

const renameColumnInput = Schema.Struct({
  column: Schema.String,
  name: Schema.String,
  board: Schema.optional(Schema.String),
});

export const renameColumn = defineTool({
  name: "rename_column",
  description:
    "Rename a column on a board. A column keeps its ID when renamed, so tickets and links stay attached to it.",
  input: renameColumnInput,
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

const reorderColumnInput = Schema.Struct({
  column: Schema.String,
  before: Schema.optional(Schema.String),
  after: Schema.optional(Schema.String),
  position: Schema.optional(Schema.Number),
  board: Schema.optional(Schema.String),
});

export const reorderColumn = defineTool({
  name: "reorder_column",
  description:
    "Reorder a column on a board by giving exactly one of `before`, `after` (column IDs) or `position` (0 is first). Reordering changes only the column order and moves no tickets.",
  input: reorderColumnInput,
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

const setColumnFlagsInput = Schema.Struct({
  column: Schema.String,
  auto_release: Schema.optional(Schema.Boolean),
  board: Schema.optional(Schema.String),
});

export const setColumnFlags = defineTool({
  name: "set_column_flags",
  description:
    "Set the `auto_release` flag of a column on a board. When `auto_release` is true, a move into the column releases the ticket's claim.",
  input: setColumnFlagsInput,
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
