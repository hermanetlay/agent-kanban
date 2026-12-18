import * as Migrator from "@effect/sql-sqlite-bun/SqliteMigrator";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import init0001 from "../../migrations/0001_init.sql" with { type: "text" };

// The migration files, bundled as text so they ship inside the executable
// (RFC-0002 section 6, "A new store"). Add a line here with each new file.
// A test fails if this list and the migrations/ folder differ.
export const bundledMigrations: Record<string, string> = {
  "0001_init": init0001,
};

/** The latest migration number the app was built with, taken from the bundled files. */
export const CURRENT: number = Math.max(
  ...Object.keys(bundledMigrations).map((k) => Number(k.split("_")[0])),
);

// The client runs one statement at a time, so a file is split on semicolons.
// That is fine while files have no trigger bodies (RFC-0002 section 6).
export const statements = (sql: string): string[] =>
  sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.replace(/--.*$/gm, "").trim() !== "");

const apply = (sqlText: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    for (const s of statements(sqlText)) yield* sql.unsafe(s);
  });

/** The loader for SqliteMigrator: `fromRecord` over the bundled files, in dev and in the executable. */
export const loader = Migrator.fromRecord(
  Object.fromEntries(
    Object.entries(bundledMigrations).map(([k, v]) => [k, apply(v)]),
  ),
);

/** Applies pending migrations. Use on a new store, or in development. */
export const migrate = Migrator.run({ loader });
