import { Effect } from "effect";
import { InvalidInput } from "./errors.ts";

const TAG_NAME = /^[a-z0-9_-]{1,50}$/;

/**
 * Lowercases a tag and checks it matches the allowed pattern (OQ-44, OQ-18).
 * Shared by Tags.rename/merge and Tickets tag add/remove so every tag path
 * accepts and rejects the same names.
 */
export const normaliseTag = (
  raw: unknown,
): Effect.Effect<string, InvalidInput> =>
  Effect.gen(function* () {
    if (typeof raw !== "string")
      return yield* new InvalidInput({
        message: "A tag name must be a string.",
      });
    const name = raw.toLowerCase();
    if (!TAG_NAME.test(name))
      return yield* new InvalidInput({
        message: `Invalid tag name "${raw}": use 1 to 50 characters of a-z, 0-9, "-" and "_".`,
      });
    return name;
  });
