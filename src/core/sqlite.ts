import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";

// Effect's Bun SQLite client leaves foreign keys off, so every connection
// runs the pragma right after opening (RFC-0002 section 3).
const foreignKeysOn = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe("PRAGMA foreign_keys = ON");
  }),
);

/**
 * SQLite client with foreign keys on. The pinned library must be loaded before this is built.
 * It does not switch the journal mode: the store (`store.ts`) does that, and a client that tried
 * to would fail on a corrupt file before any request could report `db_corrupt` (TC-VER-009).
 */
export const SqliteLive = (filename: string) =>
  foreignKeysOn.pipe(
    Layer.provideMerge(SqliteClient.layer({ filename, disableWAL: true })),
  );
