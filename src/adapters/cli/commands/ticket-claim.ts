// Ticket claim commands (plan Phase 8): claim, release, history.
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { AnyCommand, Ctx } from "../context.ts";
import {
  claimHistoryText,
  claimOkText,
  releaseOkText,
} from "../format/text.ts";
import { asHolder, globals } from "../globals.ts";
import { holderOf } from "../input.ts";

const claimCommands = (ctx: Ctx) => {
  const claim = Command.make(
    "claim",
    { ...asHolder, id: Argument.String("id") },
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
      ...asHolder,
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
    { ...globals, id: Argument.String("id") },
    (i) =>
      Effect.gen(function* () {
        const result = yield* ctx.use((client) =>
          client.getClaimHistory({ id: i.id }),
        );
        ctx.emit(i.json, result, (v) => claimHistoryText(v));
      }),
  );

  return [claim, release, history] as AnyCommand[];
};

export const ticketClaimCommands = (ctx: Ctx): AnyCommand[] =>
  claimCommands(ctx);
