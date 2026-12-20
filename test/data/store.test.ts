import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { Effect } from "effect";
import {
  Handle,
  loadCore,
  rawSql,
  seedF1,
  sqlFailure,
  T0,
  withCore,
} from "../support/index.ts";

const pragma = (name: string) =>
  Effect.map(
    rawSql<Record<string, number | string>>(`PRAGMA ${name}`),
    (r) => Object.values(r[0] ?? {})[0],
  );

describe("store", () => {
  test("TC-DATA-008 foreign keys are on for the main connection", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const fk = yield* pragma("foreign_keys");
        const f = yield* sqlFailure(
          rawSql(
            `insert into tickets (id, board_id, number, title, column_id, rank, created, updated)
             values ('LPF1-1', 'LPF1', 1, 't', 'nope', 'a', ?, ?)`,
            [T0, T0],
          ),
        );
        return { fk, code: f.code };
      }),
    );
    expect(r.fk).toBe(1);
    expect(r.code).toBe("SQLITE_CONSTRAINT_FOREIGNKEY");
  });

  test("TC-DATA-008 foreign keys are on for the Changes connection", async () => {
    const core = await loadCore();
    expect(core?.ChangesLive).toBeDefined();
    const fk = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        // `Changes.sql` is the SQL client of the Changes connection (RFC-0003 §4).
        const changes = yield* core.Changes;
        const rows = yield* changes.sql<Record<string, number>>(
          "PRAGMA foreign_keys",
        );
        return Object.values(rows[0] ?? {})[0];
      }),
    );
    expect(fk).toBe(1);
  });

  test("TC-DATA-016 WAL mode is on for the store", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const h = yield* Handle;
        return {
          mode: yield* pragma("journal_mode"),
          files: readdirSync(dirname(h.kb.file)),
        };
      }),
    );
    expect(r.mode).toBe("wal");
    expect(r.files).toContain("kb.sqlite-wal");
    expect(r.files).toContain("kb.sqlite-shm");
  });
});
