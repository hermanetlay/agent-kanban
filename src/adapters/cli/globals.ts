// The three global flags every command accepts (plan §4.4).
import { Flag } from "effect/cli";

export const globals = {
  board: Flag.optional(Flag.String("board")),
  as: Flag.optional(Flag.String("as")),
  json: Flag.Boolean("json").pipe(Flag.withDefault(false)),
};
