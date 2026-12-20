// Ticket write commands (plan Phase 7): create, update, move, link, unlink, archive, purge.
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { confirm } from "../confirm.ts";
import type { Ctx } from "../context.ts";
import { InvalidInputError } from "../format/errors.ts";
import { okLine, ticketOneText } from "../format/text.ts";
import { globals } from "../globals.ts";
import { boardOf, opt } from "../input.ts";
import { createFromSource, updateFromSource } from "./ticket-md.ts";

// Effect 4 Flag.Boolean is required unless it has a default; globals.json is not.
const optionalGlobals = {
  ...globals,
  json: Flag.Boolean("json").pipe(Flag.withDefault(false)),
};

interface ParsedLink {
  readonly type: string;
  readonly to: string;
}

/** `--link <type>:<target>`; split on the first colon only. */
const parseLink = (raw: string): ParsedLink => {
  const at = raw.indexOf(":");
  if (at === -1) throw new InvalidInputError("--link needs <type>:<ticket id>");
  return { type: raw.slice(0, at), to: raw.slice(at + 1) };
};

const writeCommands = (ctx: Ctx) => {
  const create = Command.make(
    "create",
    {
      ...optionalGlobals,
      title: Flag.optional(Flag.String("title")),
      body: Flag.optional(Flag.String("body")),
      column: Flag.optional(Flag.String("column")),
      tag: Flag.String("tag").pipe(Flag.atLeast(0)),
      link: Flag.String("link").pipe(Flag.atLeast(0)),
      before: Flag.optional(Flag.String("before")),
      after: Flag.optional(Flag.String("after")),
      from: Flag.optional(Flag.String("from")),
    },
    (i) =>
      Effect.gen(function* () {
        const from = opt(i.from);
        if (from !== undefined) {
          if (
            opt(i.title) !== undefined ||
            opt(i.body) !== undefined ||
            opt(i.column) !== undefined ||
            i.tag.length > 0 ||
            i.link.length > 0
          )
            return yield* Effect.fail(
              new InvalidInputError(
                "--from cannot be combined with other ticket flags. They cannot be used together.",
              ),
            );
          const board = boardOf(i, ctx.io.env);
          yield* createFromSource(ctx, {
            from,
            board,
            json: i.json,
          });
          return;
        }
        const title = opt(i.title) ?? "";
        const body = opt(i.body);
        const column = opt(i.column);
        const before = opt(i.before);
        const after = opt(i.after);
        const board = boardOf(i, ctx.io.env);
        const links = i.link.map(parseLink);
        const result = yield* ctx.use((client) =>
          client.createTicket({
            title,
            ...(body !== undefined ? { body } : {}),
            ...(column !== undefined ? { column } : {}),
            ...(i.tag.length > 0 ? { tags: i.tag } : {}),
            ...(links.length > 0 ? { links } : {}),
            ...(before !== undefined ? { before } : {}),
            ...(after !== undefined ? { after } : {}),
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, result, (v) => okLine(`Created ${v.id}`));
      }),
  );

  const update = Command.make(
    "update",
    {
      ...optionalGlobals,
      id: Argument.String("id"),
      title: Flag.optional(Flag.String("title")),
      body: Flag.optional(Flag.String("body")),
      tagAdd: Flag.String("tag-add").pipe(Flag.atLeast(0)),
      tagRemove: Flag.String("tag-remove").pipe(Flag.atLeast(0)),
      from: Flag.optional(Flag.String("from")),
      force: Flag.Boolean("force").pipe(Flag.withDefault(false)),
    },
    (i) =>
      Effect.gen(function* () {
        const from = opt(i.from);
        if (from !== undefined) {
          if (
            opt(i.title) !== undefined ||
            opt(i.body) !== undefined ||
            i.tagAdd.length > 0 ||
            i.tagRemove.length > 0
          )
            return yield* Effect.fail(
              new InvalidInputError(
                "--from cannot be combined with other ticket flags. They cannot be used together.",
              ),
            );
          yield* updateFromSource(ctx, {
            id: i.id,
            from,
            force: i.force,
            json: i.json,
          });
          return;
        }
        const title = opt(i.title);
        const body = opt(i.body);
        const result = yield* ctx.use((client) =>
          client.updateTicket({
            id: i.id,
            ...(title !== undefined ? { title } : {}),
            ...(body !== undefined ? { body } : {}),
            ...(i.tagAdd.length > 0 ? { tags_add: i.tagAdd } : {}),
            ...(i.tagRemove.length > 0 ? { tags_remove: i.tagRemove } : {}),
          }),
        );
        ctx.emit(i.json, result, (v) => okLine(`Updated ${v.id}`));
      }),
  );

  const move = Command.make(
    "move",
    {
      ...optionalGlobals,
      id: Argument.String("id"),
      column: Flag.optional(Flag.String("column")),
      before: Flag.optional(Flag.String("before")),
      after: Flag.optional(Flag.String("after")),
    },
    (i) =>
      Effect.gen(function* () {
        const column = opt(i.column);
        const before = opt(i.before);
        const after = opt(i.after);
        const result = yield* ctx.use((client) =>
          client.moveTicket({
            id: i.id,
            ...(column !== undefined ? { column } : {}),
            ...(before !== undefined ? { before } : {}),
            ...(after !== undefined ? { after } : {}),
          }),
        );
        ctx.emit(i.json, result, (v) => okLine(`Moved ${v.id}`));
      }),
  );

  const link = Command.make(
    "link",
    {
      ...optionalGlobals,
      from: Argument.String("from"),
      type: Argument.String("type"),
      to: Argument.String("to"),
    },
    (i) =>
      Effect.gen(function* () {
        const result = yield* ctx.use((client) =>
          client.linkTickets({ from: i.from, type: i.type, to: i.to }),
        );
        ctx.emit(i.json, result, (v) =>
          okLine(`Linked ${v.from} ${v.type} ${v.to}`),
        );
      }),
  );

  const unlink = Command.make(
    "unlink",
    {
      ...optionalGlobals,
      from: Argument.String("from"),
      type: Argument.String("type"),
      to: Argument.String("to"),
    },
    (i) =>
      Effect.gen(function* () {
        yield* ctx.use((client) =>
          client.unlinkTickets({ from: i.from, type: i.type, to: i.to }),
        );
        const result: null = null;
        ctx.emit(i.json, result, () =>
          okLine(`Unlinked ${i.from} ${i.type} ${i.to}`),
        );
      }),
  );

  const archive = Command.make(
    "archive",
    { ...optionalGlobals, id: Argument.String("id") },
    (i) =>
      Effect.gen(function* () {
        const result = yield* ctx.use((client) =>
          client.archiveTicket({ id: i.id }),
        );
        ctx.emit(i.json, result, (v) => okLine(`Archived ${v.id}`));
      }),
  );

  const purge = Command.make(
    "purge",
    {
      ...optionalGlobals,
      id: Argument.String("id"),
      yes: Flag.Boolean("yes").pipe(Flag.withDefault(false)),
    },
    (i) =>
      Effect.gen(function* () {
        const proceed = yield* confirm(ctx, {
          yes: i.yes,
          command: `kb ticket purge ${i.id}`,
          detail: () =>
            ctx
              .use((client) => client.getTicket({ id: i.id }))
              .pipe(Effect.map((t) => ticketOneText(t))),
        });
        if (!proceed) return;
        const result = yield* ctx.use((client) =>
          client.purgeTicket({ id: i.id }),
        );
        ctx.emit(i.json, result, (v) => okLine(`Purged ${v}`));
      }),
  );

  return [
    create,
    update,
    move,
    link,
    unlink,
    archive,
    purge,
    // biome-ignore lint/suspicious/noExplicitAny: commands of different input types in one list
  ] as Command.Command<string, any, any, any, any>[];
};

export const ticketWriteCommands = (
  ctx: Ctx,
): Command.Command<string, any, any, any, any>[] => writeCommands(ctx);
