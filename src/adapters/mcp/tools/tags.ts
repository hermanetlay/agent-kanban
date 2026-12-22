// Tag tools (Phase 3, lane A1).
import { Effect, Schema } from "effect";
import { boardOf } from "../env.ts";
import { deleteTagSummary } from "../summary.ts";
import { defineTool, type ToolDef } from "../tool.ts";

const deleteTagInput = Schema.Struct({
  tag: Schema.String,
  replace_with: Schema.optional(Schema.String),
  board: Schema.optional(Schema.String),
});

export const deleteTag = defineTool({
  name: "delete_tag",
  description:
    "Delete a tag from every ticket on a board, optionally replacing it with another tag (the replacement is created if it does not exist yet). Use it to clean up or merge tags; it is refused with tag_in_use while any ticket carrying the tag is claimed, and an unknown tag fails with tag_not_found.",
  input: deleteTagInput,
  run: (args, ctx) => {
    const board = boardOf(args, ctx.env);
    return ctx
      .use((client) =>
        client.deleteTag({
          tag: args.tag,
          ...(args.replace_with !== undefined
            ? { replace_with: args.replace_with }
            : {}),
          ...(board !== undefined ? { board } : {}),
        }),
      )
      .pipe(Effect.map((tickets) => ({ tag: args.tag, tickets })));
  },
  summary: deleteTagSummary,
});

// biome-ignore lint/suspicious/noExplicitAny: one array of tools with different input types
export const tagTools: ToolDef<any>[] = [deleteTag];
