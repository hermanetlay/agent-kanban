import { describe, expect, test } from "bun:test";
import { Effect, Option } from "effect";
import { Boards, Query, Tickets } from "../../src/core/index.ts";
import {
  expectError,
  rawSql,
  recordStatements,
  seedExtras,
  seedF1,
  seedF3,
  snapshot,
  T0,
  withCore,
  withFault,
} from "../support/index.ts";
import { tmpDirTracked } from "../support/tmp.ts";

const counter = (prefix: string) =>
  rawSql("select last_number from board_id_counters where prefix = ?", [
    prefix,
  ]).pipe(Effect.map((rows) => rows[0]?.last_number));

describe("boards: create and ids", () => {
  test("TC-BRD-001 first board gets LPF1, default columns and reltypes", () =>
    withCore(
      Effect.gen(function* () {
        const r = yield* Boards.create({ name: "Learning Platform FE" });
        expect(r).toEqual({ board_id: "LPF1", created: T0 });
        const cols = yield* rawSql(
          "select id, done, auto_release from columns where board_id = 'LPF1' order by position",
        );
        expect(cols.map((c) => c.id)).toEqual([
          "backlog",
          "todo",
          "in-progress",
          "review",
          "done",
        ]);
        for (const c of cols) {
          const flagged = c.id === "done" ? 1 : 0;
          expect([c.done, c.auto_release]).toEqual([flagged, flagged]);
        }
        const [b] = yield* rawSql(
          "select next_number, stale_threshold_minutes from boards where id = 'LPF1'",
        );
        expect(b?.next_number).toBe(0);
        expect(b?.stale_threshold_minutes).toBe(30);
        const types = yield* rawSql(
          "select id, inverse from reltypes where board_id = 'LPF1'",
        );
        expect(types.map((t) => t.id).sort()).toEqual([
          "blocking",
          "blocks",
          "depends-on",
          "relates-to",
        ]);
      }),
    ));

  test("TC-BRD-001 atomic: a fault after the columns leaves no board", () =>
    withCore(
      Effect.gen(function* () {
        const exit = yield* Effect.exit(
          Boards.create({ name: "Learning Platform FE" }).pipe(
            Effect.provide(withFault("boards.create.after-columns")),
          ),
        );
        expect(exit._tag).toBe("Failure");
        expect(yield* rawSql("select id from boards")).toEqual([]);
      }),
    ));

  test("TC-BRD-003 same initials get the next number", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const before = yield* rawSql("select * from boards where id='LPF1'");
        const ids: string[] = [];
        for (const name of [
          "Local Pizza Finder",
          "Lost Pets Finder",
          "Lazy Penguin Fan",
        ]) {
          ids.push((yield* Boards.create({ name })).board_id);
        }
        expect(ids).toEqual(["LPF2", "LPF3", "LPF4"]);
        expect(yield* rawSql("select * from boards where id='LPF1'")).toEqual(
          before,
        );
      }),
    ));

  test("TC-BRD-004 a deleted board's number is never reused", () =>
    withCore(
      Effect.gen(function* () {
        yield* Boards.create({ name: "Learning Platform FE" });
        yield* Boards.create({ name: "Local Pizza Finder" });
        expect(yield* counter("LPF")).toBe(2);
        yield* Boards.delete("LPF1");
        expect(yield* counter("LPF")).toBe(2);
        const r = yield* Boards.create({ name: "Lost Pets Finder" });
        expect(r.board_id).toBe("LPF3");
        expect(yield* counter("LPF")).toBe(3);
        const t = yield* Tickets.create({
          board: "LPF3",
          title: "first",
        });
        expect(t.id).toBe("LPF3-1");
      }),
    ));

  test("TC-BRD-005 renaming a board keeps its ID", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const ids = () =>
          rawSql("select id from tickets order by id").pipe(
            Effect.map((r) => r.map((x) => x.id)),
          );
        const before = yield* ids();
        yield* Boards.rename({ board: "LPF1", name: "Renamed Board" });
        expect(yield* ids()).toEqual(before);
        const [row] = yield* rawSql("select name from boards where id='LPF1'");
        expect(row?.name).toBe("Renamed Board");
        const r = yield* Boards.create({ name: "Learning Platform FE" });
        expect(r.board_id).toBe("LPF2");
      }),
    ));

  test("TC-BRD-006 creating a board with a name in use fails with board_exists", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const before = yield* snapshot();
        const e1 = yield* Effect.flip(
          Boards.create({ name: "Learning Platform FE" }),
        );
        expect(e1).toMatchObject({ _tag: "BoardExists", board_id: "LPF1" });
        expect(yield* snapshot()).toEqual(before);
        // OQ-3: the check ignores case.
        const e2 = yield* Effect.flip(
          Boards.create({ name: "learning platform fe" }),
        );
        expect(e2).toMatchObject({ _tag: "BoardExists", board_id: "LPF1" });
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-BRD-007 renaming a board to a name in use", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const before = yield* snapshot();
        const exit = yield* Effect.exit(
          Boards.rename({ board: "OT1", name: "Learning Platform FE" }),
        );
        expect(exit._tag).toBe("Failure");
        expect(yield* snapshot()).toEqual(before);
      }),
    ));
  test.todo(
    "TC-BRD-007 rename to a name in use fails with board_exists (exit 4), errors.md §2",
  );
});

describe("boards: the board rule", () => {
  test("TC-BRD-008 one board: the board is optional", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        expect(yield* Boards.resolve({})).toBe("LPF1");
      }),
    ));

  test("TC-BRD-009 several boards, no ID: board_required", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const e = yield* expectError(Boards.resolve({}), "board_required", 3);
        expect(e.boards.map((b: { id: string }) => b.id).sort()).toEqual([
          "LPF1",
          "OT1",
        ]);
        expect(e.boards.map((b: { name: string }) => b.name)).toContain(
          "Ops Team",
        );
        expect(e.message).toContain("board");
      }),
    ));

  test("TC-BRD-010 unknown board ID: board_not_found", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const e = yield* expectError(
          Boards.resolve({ board: "ZZZ9" }),
          "board_not_found",
          10,
        );
        expect(e.boards).toHaveLength(2);
      }),
    ));

  test("TC-BRD-011 a board name given as an ID: board_not_found", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const e = yield* expectError(
          Boards.resolve({ board: "Learning Platform FE" }),
          "board_not_found",
          10,
        );
        expect(e.boards).toContainEqual({
          id: "LPF1",
          name: "Learning Platform FE",
        });
      }),
    ));

  test("TC-BRD-012 the ID check is exact text", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        // Follows exact-text matching until OQ-3 is answered.
        yield* expectError(
          Boards.resolve({ board: "lpf1" }),
          "board_not_found",
          10,
        );
      }),
    ));

  test("TC-BRD-013 empty store: board-needing request", () =>
    withCore(
      Effect.gen(function* () {
        // OQ-4: both fail the same way with an empty list.
        const a = yield* Effect.flip(Query.list({}));
        expect(a).toMatchObject({
          _tag: "BoardNotFound",
          boards: [],
          message: expect.stringContaining("kb board create"),
        });
        const b = yield* Effect.flip(Query.list({ board: "LPF1" }));
        expect(b).toMatchObject({
          _tag: "BoardNotFound",
          boards: [],
          message: expect.stringContaining("kb board create"),
        });
      }),
    ));

  test("TC-BRD-014 the template variant never fails with board_required", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const r = yield* Boards.resolveForTemplate({});
        expect(Option.isNone(r)).toBe(true);
        yield* expectError(Boards.resolve({}), "board_required", 3);
      }),
    ));

  test("TC-BRD-015 the current directory is never used to choose a board", async () => {
    const { mkdirSync, writeFileSync, readdirSync } = await import(
      "node:fs"
    );
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = join(tmpDirTracked("kb-cwd-"), "ops-team");
    mkdirSync(join(dir, ".git"), { recursive: true });
    mkdirSync(join(dir, ".kanban"), { recursive: true });
    writeFileSync(join(dir, ".kanban", "marker"), "x");
    const listing = () => readdirSync(dir, { recursive: true }).sort();
    const before = listing();
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      await withCore(
        Effect.gen(function* () {
          yield* seedF3();
          yield* expectError(Boards.resolve({}), "board_required", 3);
          yield* Effect.flip(Query.list({}));
        }),
      );
    } finally {
      process.chdir(cwd);
    }
    expect(listing()).toEqual(before);
  });
});

describe("boards: list, delete, counters", () => {
  test("TC-BRD-016 list boards", () =>
    withCore(
      Effect.gen(function* () {
        expect(yield* Boards.list()).toEqual([]);
        yield* seedF3();
        const l = yield* Boards.list();
        expect(l.map((b: { id: string }) => b.id).sort()).toEqual([
          "LPF1",
          "OT1",
        ]);
        expect(l.find((b: { id: string }) => b.id === "OT1")?.name).toBe(
          "Ops Team",
        );
      }),
    ));

  test("TC-BRD-017 delete board removes its data and leaves others", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* seedExtras("LPF1");
        const ot = () => rawSql("select * from tickets where board_id = 'OT1'");
        const otBefore = yield* ot();
        const counters = yield* rawSql(
          "select * from board_id_counters order by prefix",
        );
        // The service deletes without asking (OQ-5).
        yield* Boards.delete("LPF1");
        const tables = [
          "columns",
          "reltypes",
          "tickets",
          "tags",
          "claims",
          "claim_log",
        ];
        for (const t of tables) {
          expect(
            yield* rawSql(`select 1 from ${t} where board_id = 'LPF1'`),
          ).toEqual([]);
        }
        expect(yield* rawSql("select 1 from boards where id='LPF1'")).toEqual(
          [],
        );
        expect(yield* ot()).toEqual(otBefore);
        expect(
          yield* rawSql("select * from board_id_counters order by prefix"),
        ).toEqual(counters);
      }),
    ));

  test("TC-BRD-021 a board's ticket counter is per board", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const rows = yield* rawSql("select id, next_number from boards");
        const n = Object.fromEntries(rows.map((r) => [r.id, r.next_number]));
        expect(n.LPF1).toBe(4);
        expect(n.OT1).toBe(1);
      }),
    ));

  test("TC-BRD-022 the board ID counter is per set of initials", () =>
    withCore(
      Effect.gen(function* () {
        const rec = yield* recordStatements();
        const ids: string[] = [];
        for (const name of [
          "Learning Platform FE",
          "Ops",
          "Local Pizza Finder",
        ]) {
          ids.push((yield* Boards.create({ name })).board_id);
        }
        expect(ids).toEqual(["LPF1", "O1", "LPF2"]);
        const rows = yield* rawSql(
          "select prefix, last_number from board_id_counters order by prefix",
        );
        expect(rows).toEqual([
          { prefix: "LPF", last_number: 2 },
          { prefix: "O", last_number: 1 },
        ]);
        const stmts: string[] = rec.statements();
        expect(
          stmts.filter((s) => /BEGIN IMMEDIATE/i.test(s)).length,
        ).toBeGreaterThanOrEqual(3);
      }),
    ));

  test("TC-BRD-023 deleting every board keeps the counter", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* Boards.delete("LPF1");
        expect(yield* Boards.list()).toEqual([]);
        expect(yield* counter("LPF")).toBe(1);
        const r = yield* Boards.create({ name: "Learning Platform FE" });
        expect(r.board_id).toBe("LPF2");
        expect(yield* counter("LPF")).toBe(2);
      }),
    ));
});
