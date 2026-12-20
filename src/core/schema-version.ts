import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { SchemaOutdated, SchemaTooNew } from "./errors.ts";
import { CURRENT } from "./migrations.ts";

/** The stored schema version: PRAGMA user_version. */
export const storedVersion = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql.unsafe<{ user_version: number }>(
    "PRAGMA user_version",
  );
  return rows[0]?.user_version ?? 0;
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

/**
 * The version check against the bundled CURRENT version.
 */
export const checkSchemaVersion = checkSchemaVersionWith(CURRENT);
