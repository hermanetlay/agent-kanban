// Markdown commands: `ticket export`, `ticket template`, and the `--from` forms of create and update.
// Lane C (plan §5.1) owns this file. `createFromSource` and `updateFromSource` are called by
// ticket-write.ts (lane B) when `--from` is given; lane C replaces the stubs below.
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { AnyCommand, Ctx, OpenEffect } from "../context.ts";
import { readFrom, writeTo } from "../files.ts";
import { InvalidInputError } from "../format/errors.ts";
import { jsonLine } from "../format/json.ts";
import { globals, onBoard } from "../globals.ts";
import { boardOf, opt } from "../input.ts";

export interface FromCreateArgs {
  readonly from: string; // a file path, or "-" for stdin
  readonly board: string | undefined;
  readonly before: string | undefined;
  readonly after: string | undefined;
  readonly json: boolean;
}
export interface FromUpdateArgs {
  readonly id: string;
  readonly from: string;
  readonly force: boolean;
  readonly json: boolean;
}

/** Refuses flags of `export` and `template` that would have no effect together. */
const checkFileFlags = (i: {
  readonly to: Option.Option<string>;
  readonly force: boolean;
  readonly json: boolean;
}): void => {
  if (i.force && Option.isNone(i.to))
    throw new InvalidInputError("--force needs --to <file>.");
  if (i.json && Option.isSome(i.to))
    throw new InvalidInputError("--json cannot be combined with --to.");
};

/** Raw markdown commands: print the markdown itself, or `{"text": ...}` with `--json`. */
const emitMarkdown = (
  ctx: Ctx,
  text: string,
  json: boolean,
  to: string | undefined,
  force: boolean,
): Effect.Effect<void, unknown> =>
  Effect.gen(function* () {
    if (to !== undefined) {
      yield* writeTo(to, text, force);
      return;
    }
    ctx.io.stdout(json ? jsonLine({ text }) : text);
  });

/** Import warnings go to stderr in the current output mode (plan §4.5). */
const emitWarnings = (
  ctx: Ctx,
  warnings: readonly string[],
  json: boolean,
): void => {
  const asJson = json || !ctx.io.tty;
  for (const w of warnings) {
    ctx.io.stderr(asJson ? jsonLine({ warning: w }) : `warning: ${w}\n`);
  }
};

export const createFromSource = (
  ctx: Ctx,
  args: FromCreateArgs,
): OpenEffect<void> =>
  Effect.gen(function* () {
    const text = yield* readFrom(ctx.io, args.from);
    const r = yield* ctx.use((client) =>
      client.createFromMarkdown({
        text,
        ...(args.board !== undefined ? { board: args.board } : {}),
        ...(args.before !== undefined ? { before: args.before } : {}),
        ...(args.after !== undefined ? { after: args.after } : {}),
      }),
    );
    emitWarnings(ctx, r.warnings, args.json);
    ctx.emit(args.json, r.ticket, (t) => `Created ${t.id}`);
  });

export const updateFromSource = (
  ctx: Ctx,
  args: FromUpdateArgs,
): OpenEffect<void> =>
  Effect.gen(function* () {
    const text = yield* readFrom(ctx.io, args.from);
    const r = yield* ctx.use((client) =>
      client.updateFromMarkdown({
        id: args.id,
        text,
        ...(args.force ? { force: true } : {}),
      }),
    );
    emitWarnings(ctx, r.warnings, args.json);
    ctx.emit(args.json, r.ticket, (t) => `Updated ${t.id}`);
  });

// A no-value boolean flag: `Flag.Boolean` alone is required in effect/cli.
const boolFlag = (name: string) => Flag.withDefault(Flag.Boolean(name), false);

export const ticketMdCommands = (ctx: Ctx): AnyCommand[] => {
  const exportCmd = Command.make(
    "export",
    {
      ...globals,
      id: Argument.String("id"),
      to: Flag.optional(Flag.String("to")),
      force: boolFlag("force"),
    },
    (i) =>
      Effect.gen(function* () {
        checkFileFlags(i);
        const text = yield* ctx.use((client) =>
          client.exportTicket({ id: i.id }),
        );
        yield* emitMarkdown(ctx, text, i.json, opt(i.to), i.force);
      }),
  );

  const templateCmd = Command.make(
    "template",
    {
      ...onBoard,
      to: Flag.optional(Flag.String("to")),
      force: boolFlag("force"),
    },
    (i) =>
      Effect.gen(function* () {
        checkFileFlags(i);
        const board = boardOf(i, ctx.io.env);
        const text = yield* ctx.use((client) =>
          client.ticketTemplate({ ...(board !== undefined ? { board } : {}) }),
        );
        yield* emitMarkdown(ctx, text, i.json, opt(i.to), i.force);
      }),
  );

  return [exportCmd, templateCmd] as AnyCommand[];
};
