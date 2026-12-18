// Regenerates schema.sql from the migrations (RFC-0002 section 6). Run: bun run db:schema
import { Database } from "bun:sqlite";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { applyMigrations, dumpSchema } from "./migrations.ts";
import { sqliteLibPath } from "./sqlite-lib.ts";

if (process.platform === "darwin")
  Database.setCustomSQLite(process.env.KB_SQLITE_LIB ?? sqliteLibPath());
const db = new Database(":memory:");
applyMigrations(db);
const out = join(resolve(import.meta.dir, ".."), "schema.sql");
writeFileSync(
  out,
  `-- Generated from migrations/ by bun run db:schema. Do not edit.\n${dumpSchema(db)}`,
);
console.log(`wrote ${out}`);
