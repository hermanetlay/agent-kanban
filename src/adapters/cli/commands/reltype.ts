// Relationship type commands (plan §4.2, Phase 5).
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { Ctx } from "../context.ts";
import { okLine } from "../format/text.ts";
import { globals } from "../globals.ts";
import { boardOf, opt } from "../input.ts";
import { withStoreEnv } from "./board.ts";

// `globals.json` is a required presence flag in effect/cli; give it its default.
const commandGlobals = {
  ...globals,
  json: Flag.withDefault(globals.json, false),
};

export const reltypeCommands = (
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
        client.listRelTypes({ ...(board !== undefined ? { board } : {}) }),
      );
      ctx.emit(i.json, r, (v) =>
        v.map((t) => `${t.id}  ${t.inverse}`).join("\n"),
      );
    }),
  );

  const add = Command.make(
    "add",
    {
      ...commandGlobals,
      id: Argument.String("id"),
      inverse: Argument.String("inverse"),
      name: Flag.optional(Flag.String("name")),
    },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const name = opt(i.name) ?? i.id;
        const r = yield* use((client) =>
          client.addRelType({
            id: i.id,
            name,
            inverse: i.inverse,
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, r, (v) => okLine(`Added ${v.id}`));
      }),
  );

  const remove = Command.make(
    "remove",
    { ...commandGlobals, id: Argument.String("id") },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const r = yield* use((client) =>
          client.removeRelType({
            id: i.id,
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, r, (v) => okLine(`Removed ${v.id}`));
      }),
  );

  return [list, add, remove];
};
