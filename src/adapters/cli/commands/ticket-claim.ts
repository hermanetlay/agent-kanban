// Ticket claim commands (plan Phase 8): claim, release, history.
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { Ctx } from "../context.ts";
import {
  claimHistoryText,
  claimOkText,
  releaseOkText,
} from "../format/text.ts";
import { globals } from "../globals.ts";
import { holderOf } from "../input.ts";

// Effect 4 Flag.Boolean is required unless it has a default; globals.json is not.
const optionalGlobals = {
  ...globals,
  json: Flag.Boolean("json").pipe(Flag.withDefault(false)),
};

const claimCommands = (ctx: Ctx) => {
  const claim = Command.make(
    "claim",
    { ...optionalGlobals, id: Argument.String("id") },
    (i) =>
      Effect.gen(function* () {
        const holder = holderOf(i, ctx.io.env);
        const result = yield* ctx.use((client) =>
          client.claimTicket({ id: i.id, holder }),
        );
        ctx.emit(i.json, result, (v) => claimOkText(v));
      }),
  );

  const release = Command.make(
    "release",
    {
      ...optionalGlobals,
      id: Argument.String("id"),
      force: Flag.Boolean("force").pipe(Flag.withDefault(false)),
    },
    (i) =>
      Effect.gen(function* () {
        const holder = holderOf(i, ctx.io.env);
        const result = yield* ctx.use((client) =>
          client.releaseTicket({
            id: i.id,
            holder,
            ...(i.force ? { force: true } : {}),
          }),
        );
        ctx.emit(i.json, result, (v) => releaseOkText(v));
      }),
  );

  const history = Command.make(
    "history",
    { ...optionalGlobals, id: Argument.String("id") },
    (i) =>
      Effect.gen(function* () {
        const result = yield* ctx.use((client) =>
          client.getClaimHistory({ id: i.id }),
        );
        ctx.emit(i.json, result, (v) => claimHistoryText(v));
      }),
  );

  return [
    claim,
    release,
    history,
    // biome-ignore lint/suspicious/noExplicitAny: commands of different input types in one list
  ] as Command.Command<string, any, any, any, any>[];
};

// biome-ignore lint/suspicious/noExplicitAny: a list of commands of different input types
export const ticketClaimCommands = (
  ctx: Ctx,
): Command.Command<string, any, any, any, any>[] => claimCommands(ctx);
