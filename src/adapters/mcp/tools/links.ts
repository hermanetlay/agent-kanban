// Link tools (RFC-0006 §3; plan §4.6).
import { Effect, Schema } from "effect";
import { linkTicketsSummary, unlinkTicketsSummary } from "../summary.ts";
import { defineTool, type ToolDef } from "../tool.ts";

const linkInput = Schema.Struct({
  from: Schema.String,
  type: Schema.String,
  to: Schema.String,
});

export const linkTickets = defineTool({
  name: "link_tickets",
  description:
    "Link two tickets on the same board with a relationship type. A link is stored once and shows in both directions, and type may name either side of a pair. A link to itself, to or from an archived ticket, or across boards fails with invalid_input; cycles are not checked.",
  input: linkInput,
  run: (args, ctx) =>
    ctx.use((client) =>
      client.linkTickets({ from: args.from, type: args.type, to: args.to }),
    ),
  summary: linkTicketsSummary,
});

export const unlinkTickets = defineTool({
  name: "unlink_tickets",
  description:
    "Remove a relationship link between two tickets on the same board. A link is stored once and shows in both directions, so type may name either side of a pair. A link to itself, to or from an archived ticket, or across boards fails with invalid_input, and cycles are not checked.",
  input: linkInput,
  run: (args, ctx) =>
    ctx
      .use((client) =>
        client.unlinkTickets({
          from: args.from,
          type: args.type,
          to: args.to,
        }),
      )
      .pipe(Effect.map(() => ({ ok: true as const }))),
  summary: unlinkTicketsSummary,
});

// biome-ignore lint/suspicious/noExplicitAny: one array of tools with different input types
export const linkTools: ToolDef<any>[] = [linkTickets, unlinkTickets];
