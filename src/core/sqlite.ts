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

/** SQLite client with foreign keys on. The pinned library must be loaded before this is built. */
export const SqliteLive = (filename: string) =>
  foreignKeysOn.pipe(Layer.provideMerge(SqliteClient.layer({ filename })));
