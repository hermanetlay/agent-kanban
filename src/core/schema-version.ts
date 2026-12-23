import { Context, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { NotAStore, SchemaOutdated, SchemaTooNew } from "./errors.ts";

/**
 * The path of the open file when another program made it, else null. The startup finds
 * this out once, so that a request still needs only one pragma.
 */
export class ForeignFile extends Context.Service<ForeignFile, string | null>()(
  "kb/ForeignFile",
) {}

/** The stored schema version: PRAGMA user_version. Another program's number means nothing here. */
export const storedVersion = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql.unsafe<{ user_version: number }>(
    "PRAGMA user_version",
  );
  const file = Option.getOrNull(yield* Effect.serviceOption(ForeignFile));
  if (file !== null) return yield* new NotAStore({ file });
  // This pragma always gives one row.
  return (row as NonNullable<typeof row>).user_version;
});

/**
 * The version check (RFC-0002 section 6): compares the stored version with `expected`
 * before anything is read or written. Changes nothing in either failing case.
 */
export const checkSchemaVersionWith = (expected: number) =>
  Effect.gen(function* () {
    const stored = yield* storedVersion;
    if (stored < expected)
      return yield* new SchemaOutdated({ stored, expected });
    if (stored > expected) return yield* new SchemaTooNew({ stored, expected });
  });
