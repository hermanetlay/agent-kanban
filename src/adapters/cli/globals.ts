// The flags that more than one command has (plan §4.4). A command takes only those it
// uses: the parser refuses the others, so none is dropped without a word.
import { Flag } from "effect/cli";

/** Every command has `--json`. */
export const globals = {
  json: Flag.Boolean("json").pipe(Flag.withDefault(false)),
};

/** For a command on a whole board. */
export const onBoard = {
  ...globals,
  board: Flag.optional(Flag.String("board")),
};

/** For a command that acts for a claim holder. */
export const asHolder = {
  ...globals,
  as: Flag.optional(Flag.String("as")),
};
