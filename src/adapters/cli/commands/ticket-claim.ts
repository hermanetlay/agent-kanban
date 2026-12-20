// Commands of this area. Add them to the array below (plan §4.2). The group is registered in program.ts.
import type { Command } from "effect/cli";
import type { Ctx } from "../context.ts";

// biome-ignore lint/suspicious/noExplicitAny: a list of commands of different input types
export const ticketClaimCommands = (
  _ctx: Ctx,
): Command.Command<string, any, any, any, any>[] => [];
