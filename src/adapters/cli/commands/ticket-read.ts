// Ticket read commands (plan Phase 6): list, stale, get.
import { Effect, type Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { KanbanClientShape } from "../../../client/index.ts";
import type { Ctx } from "../context.ts";
import { ticketListText, ticketOneText } from "../format/text.ts";
import { globals } from "../globals.ts";
import { boardOf, opt, toNumber } from "../input.ts";

// Effect 4 Flag.Boolean is required unless it has a default; globals.json is not.
const optionalGlobals = {
  ...globals,
  json: Flag.Boolean("json").pipe(Flag.withDefault(false)),
};

type ListInput = NonNullable<Parameters<KanbanClientShape["listTickets"]>[0]>;
type ListResult = Effect.Success<ReturnType<KanbanClientShape["listTickets"]>>;
type ListTicket = ListResult["tickets"][number];

interface ListFlags {
  readonly board: Option.Option<string>;
  readonly json: boolean;
  readonly column: Option.Option<string>;
  readonly tag: readonly string[];
  readonly claimed: boolean;
  readonly unclaimed: boolean;
  readonly stale: boolean;
  readonly archived: boolean;
  readonly hasLink: readonly string[];
  readonly noLink: readonly string[];
  readonly limit: Option.Option<string>;
  readonly cursor: Option.Option<string>;
  readonly all: boolean;
}

const listFlags = {
  ...optionalGlobals,
  column: Flag.optional(Flag.String("column")),
  tag: Flag.String("tag").pipe(Flag.atLeast(0)),
  claimed: Flag.Boolean("claimed").pipe(Flag.withDefault(false)),
  unclaimed: Flag.Boolean("unclaimed").pipe(Flag.withDefault(false)),
  stale: Flag.Boolean("stale").pipe(Flag.withDefault(false)),
  archived: Flag.Boolean("archived").pipe(Flag.withDefault(false)),
  hasLink: Flag.String("has-link").pipe(Flag.atLeast(0)),
  noLink: Flag.String("no-link").pipe(Flag.atLeast(0)),
  limit: Flag.optional(Flag.String("limit")),
  cursor: Flag.optional(Flag.String("cursor")),
  all: Flag.Boolean("all").pipe(Flag.withDefault(false)),
};

/** Parse list flags into one listTickets input. Paging keys are left out for `--all`. */
const buildListInput = (
  i: ListFlags,
  env: Record<string, string | undefined>,
  forceStale: boolean,
  withPaging: boolean,
): ListInput => {
  const board = boardOf(i, env);
  const column = opt(i.column);
  const limit = opt(i.limit);
  const cursor = opt(i.cursor);
  const claimed = i.claimed ? true : i.unclaimed ? false : undefined;
  const stale = forceStale || i.stale ? true : undefined;
  return {
    ...(board !== undefined ? { board } : {}),
    ...(column !== undefined ? { column } : {}),
    ...(i.tag.length > 0 ? { tags: i.tag } : {}),
    ...(claimed !== undefined ? { claimed } : {}),
    ...(stale !== undefined ? { stale } : {}),
    ...(i.archived ? { archived: true } : {}),
    ...(i.hasLink.length > 0 ? { has_link: i.hasLink } : {}),
    ...(i.noLink.length > 0 ? { no_link: i.noLink } : {}),
    ...(withPaging && limit !== undefined
      ? { limit: toNumber(limit) as number }
      : {}),
    ...(withPaging && cursor !== undefined ? { cursor } : {}),
  };
};

const readCommands = (ctx: Ctx) => {
  const list = (
    name: "list" | "stale",
    forceStale: boolean,
    description: string,
  ) =>
    Command.make(name, listFlags, (i) =>
      Effect.gen(function* () {
        const base = buildListInput(i, ctx.io.env, forceStale, !i.all);
        if (i.all) {
          const all = yield* ctx.use((client) =>
            Effect.gen(function* () {
              const collected: ListTicket[] = [];
              let cursor = opt(i.cursor);
              while (true) {
                const page: ListResult = yield* client.listTickets({
                  ...base,
                  ...(cursor !== undefined ? { cursor } : {}),
                });
                collected.push(...page.tickets);
                if (page.next_cursor === undefined) break;
                cursor = page.next_cursor;
              }
              return collected;
            }),
          );
          ctx.emit(i.json, all, (tickets) => ticketListText(tickets));
          return;
        }
        const result = yield* ctx.use((client) => client.listTickets(base));
        const textMode = !i.json && ctx.io.tty;
        if (!textMode || result.next_cursor === undefined) {
          ctx.emit(i.json, result, (v) => ticketListText(v.tickets));
          return;
        }
        const cursor = result.next_cursor;
        const remaining = yield* ctx.use((client) =>
          Effect.gen(function* () {
            let count = 0;
            let next: string | undefined = cursor;
            while (next !== undefined) {
              const page: ListResult = yield* client.listTickets({
                ...base,
                cursor: next,
                limit: 200,
              });
              count += page.tickets.length;
              next = page.next_cursor;
            }
            return count;
          }),
        );
        ctx.emit(i.json, result, (v) =>
          ticketListText(v.tickets, { remaining, cursor }),
        );
      }),
    ).pipe(Command.withDescription(description));

  const get = Command.make(
    "get",
    { ...optionalGlobals, id: Argument.String("id") },
    (i) =>
      Effect.gen(function* () {
        const result = yield* ctx.use((client) =>
          client.getTicket({ id: i.id }),
        );
        ctx.emit(i.json, result, (v) => ticketOneText(v));
      }),
  );

  return [
    list("list", false, "List tickets."),
    list("stale", true, "List stale tickets."),
    get,
    // biome-ignore lint/suspicious/noExplicitAny: commands of different input types in one list
  ] as Command.Command<string, any, any, any, any>[];
};

export const ticketReadCommands = (
  ctx: Ctx,
): Command.Command<string, any, any, any, any>[] => readCommands(ctx);
