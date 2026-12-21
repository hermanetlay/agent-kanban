// `kb migrate` (RFC-0005 §7, plan Phase 3): reserved in v1. Prints the §4.6
// sentence, exits 9 (not_available) and never opens or changes the store.
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { NotAvailable } from "../../../client/errors.ts";
import type { AnyCommand, Ctx } from "../context.ts";
import { globals } from "../globals.ts";

const commandGlobals = {
  ...globals,
  json: Flag.withDefault(globals.json, false),
};

export const migrateCommands = (ctx: Ctx): AnyCommand[] => {
  const migrate = Command.make("migrate", { ...commandGlobals }, () =>
    Effect.gen(function* () {
      ctx.io.stdout("kb migrate is not available in this version.\n");
      return yield* Effect.fail(new NotAvailable({ command: "migrate" }));
    }),
  );
  return [migrate];
};
