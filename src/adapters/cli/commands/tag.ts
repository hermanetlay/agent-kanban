// Tag commands (plan §4.2, Phase 5).
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { withStoreEnv } from "../../../client/store-env.ts";
import type { AnyCommand, Ctx, OpenRun } from "../context.ts";
import { okLine } from "../format/text.ts";
import { globals } from "../globals.ts";
import { boardOf, opt } from "../input.ts";

// `globals.json` is a required presence flag in effect/cli; give it its default.
const commandGlobals = {
  ...globals,
  json: Flag.withDefault(globals.json, false),
};

export const tagCommands = (ctx: Ctx): AnyCommand[] => {
  const use = <A>(
    f: (client: Parameters<Parameters<Ctx["use"]>[0]>[0]) => OpenRun<A>,
  ) => withStoreEnv(ctx.io.env, () => ctx.use(f));

  const list = Command.make("list", { ...commandGlobals }, (i) =>
    Effect.gen(function* () {
      const board = boardOf(i, ctx.io.env);
      const r = yield* use((client) =>
        client.listTags({ ...(board !== undefined ? { board } : {}) }),
      );
      ctx.emit(i.json, r, (v) =>
        v.map((t) => `${t.name}  ${t.tickets}`).join("\n"),
      );
    }),
  );

  const remove = Command.make(
    "delete",
    {
      ...commandGlobals,
      tag: Argument.String("tag"),
      replaceWith: Flag.optional(Flag.String("replace-with")),
    },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const replaceWith = opt(i.replaceWith);
        const r = yield* use((client) =>
          client.deleteTag({
            tag: i.tag,
            ...(replaceWith !== undefined ? { replace_with: replaceWith } : {}),
            ...(board !== undefined ? { board } : {}),
          }),
        );
        ctx.emit(i.json, r, (v) =>
          v.length === 0
            ? okLine(`Deleted tag ${i.tag}`)
            : v.map((t) => okLine(`Updated ${t.id}`)).join("\n"),
        );
      }),
  );

  return [list, remove];
};
