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

/** Builds the CURRENT version, loader and migrate effect for a record of migration files. */
export const migrationsFor = (record: Record<string, string>) => {
  const current = Math.max(
    0,
    ...Object.keys(record).map((k) => Number(k.split("_")[0]) || 0),
  );
  const loader = Migrator.fromRecord(
    Object.fromEntries(Object.entries(record).map(([k, v]) => [k, apply(v)])),
  );
  return {
    CURRENT: current,
    loader,
    migrate: Migrator.run({ loader }),
  };
};

const bundled = migrationsFor(bundledMigrations);

/** The latest migration number the app was built with, taken from the bundled files. */
export const CURRENT: number = bundled.CURRENT;

/** The loader for SqliteMigrator: `fromRecord` over the bundled files, in dev and in the executable. */
export const loader = bundled.loader;

/** Applies pending migrations. Use on a new store, or in development. */
export const migrate = bundled.migrate;
