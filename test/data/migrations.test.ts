import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as Migrator from "@effect/sql-sqlite-bun/SqliteMigrator";
import { Effect, Result } from "effect";
import { SqlClient } from "effect/sql";
import { applyMigrations } from "../../scripts/migrations.ts";
import { CURRENT, statements } from "../../src/core/migrations.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { Handle, rawSql, tmpDbFile, withCore } from "../support/index.ts";
import { tmpDirTracked } from "../support/tmp.ts";

const root = resolve(import.meta.dir, "../..");
const migrationsDir = join(root, "migrations");
const schemaSql = readFileSync(join(root, "schema.sql"), "utf8");

type Master = { type: string; name: string; sql: string };
const norm = (rows: readonly Master[]) =>
  rows.map((r) => ({
    type: r.type,
    name: r.name,
    sql: (r.sql ?? "").replace(/\s+/g, " ").trim(),
  }));
const MASTER =
  "select type, name, sql from sqlite_master where name not like 'sqlite_%' and name != 'effect_sql_migrations' order by name";
const memoryMaster = (db: Database) => norm(db.query(MASTER).all() as Master[]);

const schemaDb = () => {
  const db = new Database(":memory:");
  db.exec(schemaSql);
  return db;
};

/** Applies a record of migration files with the app's rules (split on semicolons) through SqliteMigrator. */
const migrateRecord = (record: Record<string, string>) => {
  const apply = (text: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      for (const s of statements(text)) yield* sql.unsafe(s);
    });
  return Migrator.run({
    loader: Migrator.fromRecord(
      Object.fromEntries(Object.entries(record).map(([k, v]) => [k, apply(v)])),
    ),
  });
};

const realFiles = () =>
  Object.fromEntries(
    readdirSync(migrationsDir)
      .filter((f) => /^\d{4}_.+\.sql$/.test(f))
      .sort()
      .map((f) => [
        f.replace(/\.sql$/, ""),
        readFileSync(join(migrationsDir, f), "utf8"),
      ]),
  );

describe("migrations", () => {
  test("TC-DATA-001 migration files applied in order equal schema.sql", async () => {
    const migrated = await withCore(Effect.map(rawSql<Master>(MASTER), norm));
    const fromSchema = memoryMaster(schemaDb());
    expect(migrated).toEqual(fromSchema);
    for (const t of migrated.filter((r) => r.type === "table"))
      expect(t.sql).toMatch(/STRICT$/);
    // Negative: an extra migration that adds a column makes the comparison fail.
    const extra = new Database(":memory:");
    applyMigrations(extra);
    extra.run("alter table boards add column extra text");
    expect(memoryMaster(extra)).not.toEqual(fromSchema);
  });

  test("TC-DATA-002 a new store has user_version equal to the latest number", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        const h = yield* Handle;
        const v = (yield* rawSql<{ user_version: number }>(
          "PRAGMA user_version",
        ))[0]?.user_version;
        return { v, exists: existsSync(h.kb.file) };
      }),
    );
    expect(r.v).toBe(CURRENT);
    expect(r.exists).toBe(true);
  });

  test("TC-DATA-023 a failed migration leaves schema and user_version unchanged", async () => {
    const bad = `create table extra_ok (x integer) strict;\ninsert into no_such_table values (1);\n`;
    const r = await Effect.runPromise(
      Effect.gen(function* () {
        yield* migrateRecord(realFiles()); // an existing store at version 1
        const failed = yield* Effect.result(
          migrateRecord({ ...realFiles(), "0002_bad": bad }),
        );
        const sql = yield* SqlClient.SqlClient;
        const v = (yield* sql.unsafe<{ user_version: number }>(
          "PRAGMA user_version",
        ))[0]?.user_version;
        const tables = (yield* sql.unsafe<{ name: string }>(
          "select name from sqlite_master where name = 'extra_ok'",
        )).map((t) => t.name);
        return { failed, v, tables };
      }).pipe(Effect.provide(SqliteLive(tmpDbFile()))),
    );
    expect(Result.isFailure(r.failed)).toBe(true);
    expect(r.v).toBe(1);
    expect(r.tables).toEqual([]);
  });

  test("TC-DATA-024 fromRecord over the bundled files gives schema.sql", async () => {
    const record: Record<string, string> = {};
    for (const f of readdirSync(migrationsDir)
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      const mod = await import(join(migrationsDir, f), {
        with: { type: "text" },
      });
      record[f.replace(/\.sql$/, "")] = mod.default as string;
    }
    const built = await Effect.runPromise(
      Effect.gen(function* () {
        yield* migrateRecord(record);
        const sql = yield* SqlClient.SqlClient;
        return norm(yield* sql.unsafe<Master>(MASTER));
      }).pipe(Effect.provide(SqliteLive(tmpDbFile()))),
    );
    expect(built).toEqual(memoryMaster(schemaDb()));
  });

  test("TC-DATA-025 CURRENT comes from the bundled files", async () => {
    // The loader takes the record as a parameter: migrationsFor(record) -> { CURRENT, loader, migrate }.
    const m = (await import("../../src/core/migrations.ts")) as unknown as {
      migrationsFor?: (r: Record<string, string>) => {
        CURRENT: number;
        migrate: Effect.Effect<unknown, unknown, SqlClient.SqlClient>;
      };
    };
    expect(typeof m.migrationsFor).toBe("function");
    const record = {
      ...realFiles(),
      "0002_test":
        "create table x (a integer) strict;\nPRAGMA user_version = 2;\n",
    };
    const mig = m.migrationsFor?.(record);
    expect(mig?.CURRENT).toBe(2);
    const v = await Effect.runPromise(
      Effect.gen(function* () {
        yield* mig?.migrate ?? Effect.void;
        const sql = yield* SqlClient.SqlClient;
        return (yield* sql.unsafe<{ user_version: number }>(
          "PRAGMA user_version",
        ))[0]?.user_version;
      }).pipe(Effect.provide(SqliteLive(tmpDbFile()))),
    );
    expect(v).toBe(2);
  });
});
