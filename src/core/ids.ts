import { Effect } from "effect";
import { InvalidInput } from "./errors.ts";

/**
 * Ticket ID shape (OQ-19): a board ID (letters then digits, matching
 * `boardIdFor`) followed by "-" and a positive number without leading zeros.
 */
const TICKET_ID = /^[A-Za-z]+\d+-[1-9]\d*$/;

/**
 * Validates a ticket ID shape and returns its canonical uppercase form (OQ-19).
 * Shared by Tickets, Links and Claims so malformed IDs get invalid_input (exit 2)
 * in every service; a well-formed ID with an unknown prefix is ticket_not_found.
 */
export const parseTicketId = (
  raw: unknown,
): Effect.Effect<string, InvalidInput> =>
  typeof raw !== "string" || !TICKET_ID.test(raw)
    ? Effect.fail(
        new InvalidInput({
          message: `Malformed ticket ID "${String(raw)}".`,
        }),
      )
    : Effect.succeed(raw.toUpperCase());

/** The ID that a new column gets from its name. Empty when the name has no letters or digits. */
export const columnIdFromName = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
