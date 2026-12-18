import type { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const migrationsDir = join(resolve(import.meta.dir, ".."), "migrations");

// Migration files are numbered NNNN_name.sql, applied in order (RFC-0002 section 6).
export const migrationFiles = (): string[] =>
  readdirSync(migrationsDir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort();

// Splits on semicolons, as the app's loader does, so files must have no trigger bodies.
export const statements = (sql: string): string[] =>
  sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.replace(/--.*$/gm, "").trim() !== "");

// Applies every migration, in order, to a database. Plain SQL only, no migrator table.
export const applyMigrations = (db: Database): void => {
  for (const file of migrationFiles()) {
    for (const s of statements(readFileSync(join(migrationsDir, file), "utf8")))
      db.run(s);
  }
};

// The schema as SQL, in creation order, with the version: what schema.sql holds.
export const dumpSchema = (db: Database): string => {
  const rows = db
    .query("select sql from sqlite_master where sql is not null order by rowid")
    .all() as { sql: string }[];
  const version = (
    db.query("pragma user_version").get() as { user_version: number }
  ).user_version;
  return `${rows.map((r) => `${r.sql};`).join("\n\n")}\n\nPRAGMA user_version = ${version};\n`;
};
