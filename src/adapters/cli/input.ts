// Small helpers shared by every command (RFC-0005 §3, plan §4.3, §4.4).
import { Option } from "effect";
import { InvalidInputError } from "./format/errors.ts";

/** An Option flag value as `string | undefined`. */
export const opt = <A>(o: Option.Option<A>): A | undefined =>
  Option.getOrUndefined(o);

/** `Number(text)` when finite, else the original text, so the core fails it with invalid_input. */
export const toNumber = (text: string): number | string => {
  const n = Number(text);
  return text.trim() !== "" && Number.isFinite(n) ? n : text;
};

/** `true` or `false` only; anything else is invalid_input. */
export const toBool = (text: string, flag: string): boolean => {
  if (text === "true") return true;
  if (text === "false") return false;
  throw new InvalidInputError(`${flag} takes true or false.`);
};

export interface GlobalFlags {
  readonly board: Option.Option<string>;
  readonly as: Option.Option<string>;
  readonly json: boolean;
}

/** `--board`, else `KB_BOARD` from io.env, else nothing. An empty `KB_BOARD` is not set. */
export const boardOf = (
  flags: Pick<GlobalFlags, "board">,
  env: Record<string, string | undefined>,
): string | undefined => opt(flags.board) ?? (env.KB_BOARD || undefined);

/** `--as`, else `KB_AGENT`. With neither, fails invalid_input before any client call. */
export const holderOf = (
  flags: Pick<GlobalFlags, "as">,
  env: Record<string, string | undefined>,
): string => {
  const holder = opt(flags.as) ?? env.KB_AGENT;
  if (holder === undefined || holder === "")
    throw new InvalidInputError(
      "No holder given: use --as <name> or set KB_AGENT.",
    );
  return holder;
};
