// Column commands (plan §4.2, Phase 5).
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { Ctx } from "../context.ts";
import { okLine } from "../format/text.ts";
import { globals } from "../globals.ts";
import { boardOf, opt, toBool, toNumber } from "../input.ts";
import { withStoreEnv } from "./board.ts";

// `globals.json` is a required presence flag in effect/cli; give it its default.
const commandGlobals = {
  ...globals,
  json: Flag.withDefault(globals.json, false),
};

const columnView = <T extends { readonly auto_release: number | boolean }>(
  c: T,
): Omit<T, "auto_release"> & { readonly auto_release: boolean } => ({
  ...c,
  auto_release: Boolean(c.auto_release),
});

export const columnCommands = (
  ctx: Ctx,
  // biome-ignore lint/suspicious/noExplicitAny: a list of commands of different input types
): Command.Command<any, any, any, any, any>[] => {
  // biome-ignore lint/suspicious/noExplicitAny: mirrors Ctx.use
  const use = <A>(
    f: (
      client: Parameters<Parameters<Ctx["use"]>[0]>[0],
    ) => Effect.Effect<A, any, any>,
  ) => withStoreEnv(ctx, () => ctx.use(f));

  const list = Command.make("list", { ...commandGlobals }, (i) =>
    Effect.gen(function* () {
      const board = boardOf(i, ctx.io.env);
      const r = yield* use((client) =>
        client.listColumns({ ...(board !== undefined ? { board } : {}) }),
      );
      const columns = r.map(columnView);
      ctx.emit(i.json, columns, (v) =>
        v
          .map(
            (c) =>
              `${c.position}  ${c.id}  ${c.name}${c.auto_release ? "  [auto-release]" : ""}`,
          )
          .join("\n"),
      );
    }),
  );

  const add = Command.make(
    "add",
    {
      ...commandGlobals,
      name: Argument.String("name"),
      position: Flag.optional(Flag.String("position")),
      autoRelease: Flag.optional(Flag.String("auto-release")),
    },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const position = opt(i.position);
        const autoRelease = opt(i.autoRelease);
        const input = {
          name: i.name,
          ...(position !== undefined
            ? { position: toNumber(position) as number }
            : {}),
          ...(autoRelease !== undefined
            ? { auto_release: toBool(autoRelease, "--auto-release") }
            : {}),
          ...(board !== undefined ? { board } : {}),
        };
        const r = yield* use((client) => client.addColumn(input));
        ctx.emit(i.json, columnView(r), (v) => okLine(`Added column ${v.id}`));
      }),
  );

  const rename = Command.make(
    "rename",
    {
      ...commandGlobals,
      column: Argument.String("column"),
      name: Argument.String("name"),
    },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const r = yield* use((client) =>
          client.renameColumn({
            column: i.column,
            name: i.name,
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, r, (v) => okLine(`Renamed ${v.id} to ${v.name}`));
      }),
  );

  const remove = Command.make(
    "remove",
    {
      ...commandGlobals,
      column: Argument.String("column"),
      moveTo: Flag.optional(Flag.String("move-to")),
    },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const moveTo = opt(i.moveTo);
        const r = yield* use((client) =>
          client.removeColumn({
            column: i.column,
            ...(moveTo !== undefined ? { move_to: moveTo } : {}),
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, r, (v) => okLine(`Removed ${v.column}`));
      }),
  );

  const reorder = Command.make(
    "reorder",
    {
      ...commandGlobals,
      column: Argument.String("column"),
      before: Flag.optional(Flag.String("before")),
      after: Flag.optional(Flag.String("after")),
      position: Flag.optional(Flag.String("position")),
    },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const before = opt(i.before);
        const after = opt(i.after);
        const position = opt(i.position);
        const r = yield* use((client) =>
          client.reorderColumn({
            column: i.column,
            ...(before !== undefined ? { before } : {}),
            ...(after !== undefined ? { after } : {}),
            ...(position !== undefined
              ? { position: toNumber(position) as number }
              : {}),
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, r.map(columnView), () =>
          okLine(`Reordered ${i.column}`),
        );
      }),
  );

  const setFlags = Command.make(
    "set-flags",
    {
      ...commandGlobals,
      column: Argument.String("column"),
      autoRelease: Flag.optional(Flag.String("auto-release")),
    },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const autoRelease = opt(i.autoRelease);
        const r = yield* use((client) =>
          client.setColumnFlags({
            column: i.column,
            ...(autoRelease !== undefined
              ? { auto_release: toBool(autoRelease, "--auto-release") }
              : {}),
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, { ...r, auto_release: Boolean(r.auto_release) }, (v) =>
          okLine(`Updated ${v.id}`),
        );
      }),
  );

  return [list, add, rename, remove, reorder, setFlags];
};
