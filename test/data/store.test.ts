import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { Effect } from "effect";
import {
  Handle,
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
