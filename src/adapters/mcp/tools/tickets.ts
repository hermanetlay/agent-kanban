// Ticket tools (RFC-0006 §3).
import { Effect, Schema } from "effect";
import { boardOf } from "../env.ts";
import { listTicketsSummary, ticketViewSummary } from "../summary.ts";
import { defineTool, type ToolDef } from "../tool.ts";

const listTicketsInput = Schema.Struct({
  column: Schema.optional(Schema.String),
  tags: Schema.optional(Schema.Array(Schema.String)),
  claimed: Schema.optional(Schema.Boolean),
  stale: Schema.optional(Schema.Boolean),
  archived: Schema.optional(Schema.Boolean),
  has_link: Schema.optional(Schema.Array(Schema.String)),
  no_link: Schema.optional(Schema.Array(Schema.String)),
  limit: Schema.optional(Schema.Number),
  cursor: Schema.optional(Schema.String),
  board: Schema.optional(Schema.String),
});

export const listTickets = defineTool({
  name: "list_tickets",
  description:
    "List tickets on a board, then claim one, work on it, and release it or move it to a releasing column. Lists active tickets only by default; pass archived: true to list archived tickets only. has_link needs every listed type and no_link needs none of them; returns at most 50 tickets by default and 200 at most, and pass next_cursor back as cursor for more.",
  input: listTicketsInput,
  run: (args, ctx) => {
    const board = boardOf(args, ctx.env);
    const input = {
      ...(board !== undefined ? { board } : {}),
      ...(args.column !== undefined ? { column: args.column } : {}),
      ...(args.tags !== undefined ? { tags: args.tags } : {}),
      ...(args.claimed !== undefined ? { claimed: args.claimed } : {}),
      ...(args.stale !== undefined ? { stale: args.stale } : {}),
      ...(args.archived !== undefined ? { archived: args.archived } : {}),
      ...(args.has_link !== undefined ? { has_link: args.has_link } : {}),
      ...(args.no_link !== undefined ? { no_link: args.no_link } : {}),
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
      ...(args.cursor !== undefined ? { cursor: args.cursor } : {}),
    };
    return ctx.use((client) =>
      Effect.gen(function* () {
        const page = yield* client.listTickets(input);
        if (page.next_cursor === undefined) return page;
        // Count the remaining pages for the summary; keep the count off the
        // serialized result so structuredContent stays {board, tickets, next_cursor?}.
        let remaining = 0;
        let cursor: string | undefined = page.next_cursor;
        while (cursor !== undefined) {
          const more: typeof page = yield* client.listTickets({
            ...input,
            cursor,
            limit: 200,
          });
          remaining += more.tickets.length;
          cursor = more.next_cursor;
        }
        return Object.defineProperty({ ...page }, "remaining", {
          value: remaining,
          enumerable: false,
        });
      }),
    );
  },
  summary: listTicketsSummary,
});

const getTicketInput = Schema.Struct({
  id: Schema.String,
});

export const getTicket = defineTool({
  name: "get_ticket",
  description:
    "Get one ticket by ID with its full body, tags, links and current claim. Use it after list_tickets when you need the text or details before working on the ticket.",
  input: getTicketInput,
  run: (args, ctx) => ctx.use((client) => client.getTicket({ id: args.id })),
  summary: ticketViewSummary,
});

const ticketLinkInput = Schema.Struct({
  type: Schema.String,
  to: Schema.String,
});

const createTicketInput = Schema.Struct({
  title: Schema.String,
  body: Schema.optional(Schema.String),
  column: Schema.optional(Schema.String),
  tags: Schema.optional(Schema.Array(Schema.String)),
  links: Schema.optional(Schema.Array(ticketLinkInput)),
  before: Schema.optional(Schema.String),
  after: Schema.optional(Schema.String),
  board: Schema.optional(Schema.String),
});

export const createTicket = defineTool({
  name: "create_ticket",
  description:
    "Create a ticket on a board, optionally in a column and with tags or links. Returns the new ticket with its ID, board and rev; use it to add work that is not on the board yet.",
  input: createTicketInput,
  run: (args, ctx) => {
    const board = boardOf(args, ctx.env);
    const input = {
      ...(board !== undefined ? { board } : {}),
      ...(args.body !== undefined ? { body: args.body } : {}),
      ...(args.column !== undefined ? { column: args.column } : {}),
      ...(args.tags !== undefined ? { tags: args.tags } : {}),
      ...(args.links !== undefined ? { links: args.links } : {}),
      ...(args.before !== undefined ? { before: args.before } : {}),
      ...(args.after !== undefined ? { after: args.after } : {}),
      title: args.title,
    };
    return ctx.use((client) => client.createTicket(input));
  },
  summary: ticketViewSummary,
});

const updateTicketInput = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  body: Schema.optional(Schema.String),
  tags_add: Schema.optional(Schema.Array(Schema.String)),
  tags_remove: Schema.optional(Schema.Array(Schema.String)),
});

export const updateTicket = defineTool({
  name: "update_ticket",
  description:
    "Update a ticket's title, body or tags by ID without a revision check. Pass tags_add to add tags and tags_remove to remove them; use it for small, immediate edits.",
  input: updateTicketInput,
  run: (args, ctx) => {
    const input = {
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.body !== undefined ? { body: args.body } : {}),
      ...(args.tags_add !== undefined ? { tags_add: args.tags_add } : {}),
      ...(args.tags_remove !== undefined
        ? { tags_remove: args.tags_remove }
        : {}),
      id: args.id,
    };
    return ctx.use((client) => client.updateTicket(input));
  },
  summary: ticketViewSummary,
});

const moveTicketInput = Schema.Struct({
  id: Schema.String,
  column: Schema.optional(Schema.String),
  before: Schema.optional(Schema.String),
  after: Schema.optional(Schema.String),
});

export const moveTicket = defineTool({
  name: "move_ticket",
  description:
    "Move a ticket to another column or reorder it within its column, optionally before or after another ticket. Moving into a column that releases claims releases the ticket's claim; returns the moved ticket.",
  input: moveTicketInput,
  run: (args, ctx) => {
    const input = {
      ...(args.column !== undefined ? { column: args.column } : {}),
      ...(args.before !== undefined ? { before: args.before } : {}),
      ...(args.after !== undefined ? { after: args.after } : {}),
      id: args.id,
    };
    return ctx.use((client) => client.moveTicket(input));
  },
  summary: ticketViewSummary,
});

// biome-ignore lint/suspicious/noExplicitAny: one array of tools with different input types
export const ticketTools: ToolDef<any>[] = [
  listTickets,
  getTicket,
  createTicket,
  updateTicket,
  moveTicket,
];
