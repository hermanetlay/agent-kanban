import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { migrationFiles } from "../scripts/migrations.ts";
import { bundledMigrations, CURRENT, migrate } from "../src/core/migrations.ts";
import { storedVersion } from "../src/core/schema-version.ts";
import { SqliteLive } from "../src/core/sqlite.ts";
import { tmpDirTracked } from "./support/tmp.ts";

const tmpDb = () => join(tmpDirTracked("kb-test-"), "kb.sqlite");

test("TC-DATA-024 every file in migrations/ is bundled, and nothing else", () => {
  const files = migrationFiles().map((f) => f.replace(/\.sql$/, ""));
  expect(Object.keys(bundledMigrations).sort()).toEqual(files);
  expect(readdirSync(join(import.meta.dir, "../migrations")).length).toBe(
    files.length,
  );
});

test("TC-DATA-025 CURRENT is the latest migration number", () => {
  const last = migrationFiles().at(-1) ?? "";
  expect(CURRENT).toBe(Number(last.split("_")[0]));
});

test("TC-DATA-002 a new store has user_version equal to CURRENT", async () => {
  const program = Effect.gen(function* () {
    yield* migrate;
    return yield* storedVersion;
  });
  const v = await Effect.runPromise(
    program.pipe(Effect.provide(SqliteLive(tmpDb()))),
  );
  expect(v).toBe(CURRENT);
});

test("TC-DATA-008 every connection has foreign keys on", async () => {
  const program = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql.unsafe<{ foreign_keys: number }>(
      "PRAGMA foreign_keys",
    );
    return rows[0]?.foreign_keys;
  });
  expect(
    await Effect.runPromise(program.pipe(Effect.provide(SqliteLive(tmpDb())))),
  ).toBe(1);
});
