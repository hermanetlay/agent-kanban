// Markdown commands: `ticket export`, `ticket template`, and the `--from` forms of create and update.
// Lane C (plan §5.1) owns this file. `createFromSource` and `updateFromSource` are called by
// ticket-write.ts (lane B) when `--from` is given; lane C replaces the stubs below.
import { Effect } from "effect";
import type { Command } from "effect/cli";
import type { Ctx } from "../context.ts";
import { InvalidInputError } from "../format/errors.ts";

export interface FromCreateArgs {
  readonly from: string; // a file path, or "-" for stdin
  readonly board: string | undefined;
  readonly json: boolean;
}
export interface FromUpdateArgs {
  readonly id: string;
  readonly from: string;
  readonly force: boolean;
  readonly json: boolean;
}

export const createFromSource = (
  _ctx: Ctx,
  _args: FromCreateArgs,
  // biome-ignore lint/suspicious/noExplicitAny: error channel is open
): Effect.Effect<void, any> =>
  Effect.fail(new InvalidInputError("create --from is not implemented yet."));

export const updateFromSource = (
  _ctx: Ctx,
  _args: FromUpdateArgs,
  // biome-ignore lint/suspicious/noExplicitAny: error channel is open
): Effect.Effect<void, any> =>
  Effect.fail(new InvalidInputError("update --from is not implemented yet."));

// biome-ignore lint/suspicious/noExplicitAny: a list of commands of different input types
export const ticketMdCommands = (
  _ctx: Ctx,
): Command.Command<string, any, any, any, any>[] => [];
