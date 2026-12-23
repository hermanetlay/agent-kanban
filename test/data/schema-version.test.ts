import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { SchemaTooNew } from "../../src/core/errors.ts";
import { CURRENT } from "../../src/core/migrations.ts";
import { checkSchemaVersionWith } from "../../src/core/schema-version.ts";
import {
  expectError,
  Handle,
  loadCore,
  rawSql,
  seedF1,
  withCore,
} from "../support/index.ts";

describe("schema version", () => {
  test("TC-DATA-027 the version check reads user_version, not effect_sql_migrations", async () => {
    const core = await loadCore();
    const err = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const h = yield* Handle;
        yield* rawSql("PRAGMA user_version = 2");
        const migrations = yield* rawSql<{ migration_id: number }>(
          "select migration_id from effect_sql_migrations",
        );
        expect(migrations.map((m) => m.migration_id)).toEqual([1]);
        const read = h.core
          ? (yield* core.Db).read((yield* core.Boards).list())
          : checkSchemaVersionWith(CURRENT);
        return yield* expectError(read, "schema_too_new", {
          fields: { stored: 2, expected: 1 },
        });
      }),
    );
    expect(err).toBeInstanceOf(SchemaTooNew);
  });
});
