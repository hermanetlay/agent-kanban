import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Tickets } from "../../src/core/index.ts";
import {
  expectError,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  withCore,
  withFault,
} from "../support/index.ts";

const ids = (board: string) =>
  rawSql("select id from columns where board_id = ? order by position", [
    board,
  ]).pipe(Effect.map((r) => r.map((c) => c.id as string)));
const positions = (board: string) =>
  rawSql("select position from columns where board_id = ? order by position", [
    board,
  ]).pipe(Effect.map((r) => r.map((c) => c.position as number)));
const col = (board: string, id: string) =>
  rawSql("select * from columns where board_id = ? and id = ?", [
    board,
    id,
  ]).pipe(Effect.map((r) => r[0]));
const ticketColumn = (id: string) =>
  rawSql("select column_id from tickets where id = ?", [id]).pipe(
    Effect.map((r) => r[0]?.column_id as string),
  );

const DEFAULTS = ["backlog", "todo", "in-progress", "review", "done"];

describe("columns", () => {
  test("TC-COL-001 default columns and flags", () =>
    withCore(
      Effect.gen(function* () {
        yield* Boards.create({ name: "Learning Platform FE" });
        const cols = yield* Boards.listColumns("LPF1");
        expect(cols.map((c: { name: string }) => c.name)).toEqual([
          "Backlog",
          "Todo",
          "In Progress",
          "Review",
          "Done",
        ]);
        const rows = yield* rawSql(
          "select id, done, auto_release from columns where board_id='LPF1'",
        );
        for (const r of rows) {
          const on = r.id === "done" ? 1 : 0;
          expect([r.done, r.auto_release]).toEqual([on, on]);
        }
      }),
    ));

  test("TC-COL-002 add a column at the end and at a position", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* Boards.addColumn({ board: "LPF1", name: "Code Review" });
        yield* Boards.addColumn({ board: "LPF1", name: "Triage", position: 0 });
        expect(yield* ids("LPF1")).toEqual([
          "triage",
          ...DEFAULTS,
          "code-review",
        ]);
        expect(yield* positions("LPF1")).toEqual([0, 1, 2, 3, 4, 5, 6]);
      }),
    ));

  test("TC-COL-003 add with flags: all four combinations", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const combos: [number, number][] = [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ];
        for (const [i, [done, auto]] of combos.entries()) {
          yield* Boards.addColumn({
            board: "LPF1",
            name: `Extra ${String.fromCharCode(97 + i)}`,
            done: done === 1,
            auto_release: auto === 1,
          });
          const row = yield* col(
            "LPF1",
            `extra-${String.fromCharCode(97 + i)}`,
          );
          expect([row?.done, row?.auto_release]).toEqual([done, auto]);
        }
      }),
    ));

  test("TC-COL-004 rename keeps the ID", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Boards.renameColumn({
          board: "LPF1",
          column: "in-progress",
          name: "Doing",
        });
        const row = yield* col("LPF1", "in-progress");
        expect(row?.name).toBe("Doing");
        expect(yield* ticketColumn("LPF1-4")).toBe("in-progress");
      }),
    ));

  test("TC-COL-005 reorder with before, after and position", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* Boards.reorderColumn({
          board: "LPF1",
          column: "review",
          before: "todo",
        });
        expect(yield* ids("LPF1")).toEqual([
          "backlog",
          "review",
          "todo",
          "in-progress",
          "done",
        ]);
        yield* Boards.reorderColumn({
          board: "LPF1",
          column: "backlog",
          after: "in-progress",
        });
        expect(yield* ids("LPF1")).toEqual([
          "review",
          "todo",
          "in-progress",
          "backlog",
          "done",
        ]);
        yield* Boards.reorderColumn({
          board: "LPF1",
          column: "done",
          position: 0,
        });
        expect(yield* ids("LPF1")).toEqual([
          "done",
          "review",
          "todo",
          "in-progress",
          "backlog",
        ]);
        // OQ-9: positions start at 0, no gaps.
        expect(yield* positions("LPF1")).toEqual([0, 1, 2, 3, 4]);
      }),
    ));

  test("TC-COL-006 set and clear flags independently", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const flags = () =>
          col("LPF1", "review").pipe(
            Effect.map((r) => [r?.done, r?.auto_release]),
          );
        expect(yield* flags()).toEqual([0, 0]);
        yield* Boards.setColumnFlags({
          board: "LPF1",
          column: "review",
          done: true,
        });
        expect(yield* flags()).toEqual([1, 0]);
        yield* Boards.setColumnFlags({
          board: "LPF1",
          column: "review",
          auto_release: true,
        });
        expect(yield* flags()).toEqual([1, 1]);
        yield* Boards.setColumnFlags({
          board: "LPF1",
          column: "review",
          done: false,
        });
        expect(yield* flags()).toEqual([0, 1]);
      }),
    ));

  test("TC-COL-007 remove an empty column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* Boards.removeColumn({ board: "LPF1", column: "review" });
        expect(yield* ids("LPF1")).toEqual([
          "backlog",
          "todo",
          "in-progress",
          "done",
        ]);
        expect(yield* positions("LPF1")).toEqual([0, 1, 2, 3]);
      }),
    ));

  test("TC-COL-008 remove a column that holds tickets, no target", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        yield* expectError(
          Boards.removeColumn({ board: "LPF1", column: "todo" }),
          "column_not_empty",
          25,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));
  test.todo(
    "TC-COL-008 archived tickets count as holding tickets (OQ-8, errors.md §2)",
  );

  test("TC-COL-009 remove a column with a target moves the tickets", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Boards.removeColumn({
          board: "LPF1",
          column: "todo",
          move_to: "backlog",
        });
        expect(yield* ticketColumn("LPF1-2")).toBe("backlog");
        expect(yield* ticketColumn("LPF1-3")).toBe("backlog");
        expect(yield* col("LPF1", "todo")).toBeUndefined();
        // Moved tickets sit at the bottom of the target in their old order.
        const order = yield* rawSql(
          "select id from tickets where column_id='backlog' and board_id='LPF1' order by rank",
        );
        expect(order.map((r) => r.id)).toEqual(["LPF1-1", "LPF1-2", "LPF1-3"]);
      }),
    ));

  test("TC-COL-009 atomic: a fault part-way leaves everything as before", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        const exit = yield* Effect.exit(
          Boards.removeColumn({
            board: "LPF1",
            column: "todo",
            move_to: "backlog",
          }).pipe(Effect.provide(withFault("columns.remove.after-some-moved"))),
        );
        expect(exit._tag).toBe("Failure");
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-COL-010 remove with a bad target", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        const same = yield* Effect.exit(
          Boards.removeColumn({
            board: "LPF1",
            column: "todo",
            move_to: "todo",
          }),
        );
        expect(same._tag).toBe("Failure");
        expect(yield* snapshot()).toEqual(before);
        yield* expectError(
          Boards.removeColumn({
            board: "LPF1",
            column: "todo",
            move_to: "nope",
          }),
          "column_not_found",
          12,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-COL-016 duplicate column name or ID", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* expectError(
          Boards.addColumn({ board: "LPF1", name: "Todo" }),
          "column_exists",
          6,
        );
        // "To-Do" has a different id (to-do), so it is accepted.
        yield* Boards.addColumn({ board: "LPF1", name: "To-Do" });
        expect(yield* ids("LPF1")).toContain("to-do");
        yield* expectError(
          Boards.renameColumn({
            board: "LPF1",
            column: "review",
            name: "Todo",
          }),
          "column_exists",
          6,
        );
        // The primary key (board_id, id) rejects a raw duplicate.
        const dup = yield* Effect.exit(
          rawSql(
            "insert into columns (board_id, id, name, position, done, auto_release) values ('LPF1','todo','x',99,0,0)",
          ),
        );
        expect(dup._tag).toBe("Failure");
      }),
    ));

  test("TC-COL-017 unknown column ID in column operations and moves", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        const calls = [
          Tickets.move({ id: "LPF1-1", column: "nope" }),
          Boards.renameColumn({ board: "LPF1", column: "nope", name: "X" }),
          Boards.reorderColumn({ board: "LPF1", column: "nope", position: 0 }),
          Boards.setColumnFlags({ board: "LPF1", column: "nope", done: true }),
          Boards.removeColumn({ board: "LPF1", column: "nope" }),
        ];
        for (const c of calls) {
          yield* expectError(c, "column_not_found", 12);
          expect(yield* snapshot()).toEqual(before);
        }
      }),
    ));

  test("TC-COL-018 column operations follow the board rule", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const lpf = yield* rawSql(
          "select * from columns where board_id='LPF1'",
        );
        yield* expectError(
          Boards.addColumn({ name: "Extra" }),
          "board_required",
          3,
        );
        yield* expectError(
          Boards.addColumn({ board: "ZZZ9", name: "Extra" }),
          "board_not_found",
          10,
        );
        yield* Boards.addColumn({ board: "OT1", name: "Extra" });
        expect(yield* ids("OT1")).toContain("extra");
        expect(
          yield* rawSql("select * from columns where board_id='LPF1'"),
        ).toEqual(lpf);
      }),
    ));

  test("TC-COL-019 two boards have independent columns", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const all = (b: string) =>
          rawSql("select * from columns where board_id = ?", [b]);
        const lpf = yield* all("LPF1");
        const ot = yield* all("OT1");
        yield* Boards.addColumn({ board: "LPF1", name: "QA" });
        expect(yield* all("OT1")).toEqual(ot);
        const lpf2 = yield* all("LPF1");
        yield* Boards.renameColumn({
          board: "OT1",
          column: "todo",
          name: "Next",
        });
        expect(yield* all("LPF1")).toEqual(lpf2);
        expect(lpf2.length).toBe(lpf.length + 1);
      }),
    ));

  test("TC-COL-020 the default column for a new ticket after changes", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const create = () =>
          Tickets.create({ board: "LPF1", title: "t" }).pipe(
            Effect.flatMap((t) => ticketColumn(t.id)),
          );
        expect(yield* create()).toBe("backlog");
        yield* Boards.renameColumn({
          board: "LPF1",
          column: "backlog",
          name: "Inbox",
        });
        expect(yield* create()).toBe("backlog");
        yield* Boards.reorderColumn({
          board: "LPF1",
          column: "todo",
          position: 0,
        });
        expect(yield* create()).toBe("todo");
        yield* Boards.removeColumn({
          board: "LPF1",
          column: "todo",
          move_to: "backlog",
        });
        // OQ-6: the first column by position.
        const first = (yield* ids("LPF1"))[0];
        expect(yield* create()).toBe(first as string);
      }),
    ));

  test("TC-COL-021 reorderColumn placement rules", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* Boards.reorderColumn({
          board: "LPF1",
          column: "done",
          position: 0,
        });
        expect((yield* ids("LPF1"))[0]).toBe("done");

        const bad: [string, Effect.Effect<unknown, unknown, never>, string][] =
          [
            [
              "position out of range",
              Boards.reorderColumn({
                board: "LPF1",
                column: "done",
                position: 5,
              }),
              "InvalidInput",
            ],
            [
              "before and after together",
              Boards.reorderColumn({
                board: "LPF1",
                column: "done",
                before: "review",
                after: "todo",
              }),
              "InvalidInput",
            ],
            [
              "unknown anchor",
              Boards.reorderColumn({
                board: "LPF1",
                column: "done",
                before: "nope",
              }),
              "ColumnNotFound",
            ],
          ];
        for (const [, call, tag] of bad) {
          const before = yield* snapshot();
          const e = yield* Effect.flip(call);
          expect(e).toMatchObject({ _tag: tag });
          expect(yield* snapshot()).toEqual(before);
        }
        yield* Boards.reorderColumn({
          board: "LPF1",
          column: "done",
          before: "todo",
        });
        const order = yield* ids("LPF1");
        expect(order.indexOf("done")).toBe(order.indexOf("todo") - 1);
      }),
    ));
});
