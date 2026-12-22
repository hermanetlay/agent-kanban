// The board tools (RFC-0006 §3).
import { Effect, Schema } from "effect";
import { holderOf } from "../env.ts";
import { createBoardSummary, releaseBoardClaimsSummary } from "../summary.ts";
import { defineTool, type ToolDef } from "../tool.ts";

const createBoardInput = Schema.Struct({
  name: Schema.String,
});

export const createBoard = defineTool({
  name: "create_board",
  description:
    "Create a new kanban board and return its ID. Use it when you need a fresh board; board names are unique regardless of case.",
  input: createBoardInput,
  run: (args, ctx) =>
    ctx.use((client) => client.createBoard({ name: args.name })),
  summary: createBoardSummary,
});

const releaseBoardClaimsInput = Schema.Struct({
  board: Schema.optional(Schema.String),
  holder: Schema.optional(Schema.String),
});

export const releaseBoardClaims = defineTool({
  name: "release_board_claims",
  description:
    "Release every claim on a board. The board is always required for this tool and is never taken from KB_BOARD; use it to clear all claims after a crash or when agents have stopped.",
  input: releaseBoardClaimsInput,
  run: (args, ctx) => {
    const holder = holderOf(args, ctx.env);
    const board = args.board;
    return ctx
      .use((client) =>
        client.releaseBoardClaims({
          ...(board !== undefined ? { board } : {}),
          holder,
        }),
      )
      .pipe(Effect.map((released) => ({ released })));
  },
  summary: releaseBoardClaimsSummary,
});

// biome-ignore lint/suspicious/noExplicitAny: one array of tools with different input types
export const boardTools: ToolDef<any>[] = [createBoard, releaseBoardClaims];
