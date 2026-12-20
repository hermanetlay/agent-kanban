import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  expectFault,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  TABLES,
  withCore,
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
const nonColumnSnapshot = () => snapshot(TABLES.filter((t) => t !== "columns"));

const DEFAULTS = ["backlog", "todo", "in-progress", "review", "done"];

describe("columns", () => {
  test("TC-COL-001 default columns and flags", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        yield* boards.create({ name: "Learning Platform FE" });
        const cols = yield* boards.listColumns({ board: "LPF1" });
        expect(cols.map((c: { name: string }) => c.name)).toEqual([
          "Backlog",
          "Todo",
          "In Progress",
          "Review",
          "Done",
        ]);
        const rows = yield* rawSql(
          "select id, auto_release from columns where board_id='LPF1'",
        );
        // Only Done releases claims; no column carries a meaning beyond that.
        for (const r of rows)
          expect(r.auto_release).toBe(r.id === "done" ? 1 : 0);
      }),
    ));

  test("TC-COL-002 add a column at the end and at a position", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const before = yield* nonColumnSnapshot();
        yield* boards.addColumn({ board: "LPF1", name: "Code Review" });
        expect(yield* nonColumnSnapshot()).toEqual(before);
        yield* boards.addColumn({ board: "LPF1", name: "Triage", position: 0 });
        expect(yield* nonColumnSnapshot()).toEqual(before);
        expect(yield* ids("LPF1")).toEqual([
          "triage",
          ...DEFAULTS,
          "code-review",
        ]);
        expect(yield* positions("LPF1")).toEqual([0, 1, 2, 3, 4, 5, 6]);
      }),
    ));

  test("TC-COL-003 add with and without auto_release", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const boards = yield* Boards;
        for (const [i, auto] of [0, 1].entries()) {
          yield* boards.addColumn({
            board: "LPF1",
            name: `Extra ${String.fromCharCode(97 + i)}`,
            auto_release: auto === 1,
          });
          const row = yield* col(
            "LPF1",
            `extra-${String.fromCharCode(97 + i)}`,
          );
          expect(row?.auto_release).toBe(auto);
        }
        // Left out, the flag is off.
        yield* boards.addColumn({ board: "LPF1", name: "Extra c" });
        expect((yield* col("LPF1", "extra-c"))?.auto_release).toBe(0);
      }),
    ));

  test("TC-COL-004 rename keeps the ID", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        yield* boards.renameColumn({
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
        yield* seedF2();
        const boards = yield* Boards;
        const before = yield* nonColumnSnapshot();
        yield* boards.reorderColumn({
          board: "LPF1",
          column: "review",
          before: "todo",
        });
        expect(yield* nonColumnSnapshot()).toEqual(before);
        expect(yield* ids("LPF1")).toEqual([
          "backlog",
          "review",
          "todo",
          "in-progress",
          "done",
        ]);
        yield* boards.reorderColumn({
          board: "LPF1",
          column: "backlog",
          after: "done",
        });
        expect(yield* nonColumnSnapshot()).toEqual(before);
        expect(yield* ids("LPF1")).toEqual([
          "review",
          "todo",
          "in-progress",
          "done",
          "backlog",
        ]);
        yield* boards.reorderColumn({
          board: "LPF1",
          column: "todo",
          position: 0,
        });
        expect(yield* nonColumnSnapshot()).toEqual(before);
        expect(yield* ids("LPF1")).toEqual([
          "todo",
          "review",
          "in-progress",
          "done",
          "backlog",
        ]);
        // OQ-9: positions start at 0, no gaps.
        expect(yield* positions("LPF1")).toEqual([0, 1, 2, 3, 4]);
      }),
    ));

  test("TC-COL-006 set and clear auto_release; a left-out flag is unchanged", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const boards = yield* Boards;
        const flag = (id: string) =>
          col("LPF1", id).pipe(Effect.map((r) => r?.auto_release));
        expect(yield* flag("review")).toBe(0);
        expect(yield* flag("done")).toBe(1);
        yield* boards.setColumnFlags({
          board: "LPF1",
          column: "review",
          auto_release: true,
        });
        expect(yield* flag("review")).toBe(1);
        expect(yield* flag("done")).toBe(1);
        // No flag given: nothing changes.
        yield* boards.setColumnFlags({ board: "LPF1", column: "done" });
        expect(yield* flag("done")).toBe(1);
        yield* boards.setColumnFlags({
          board: "LPF1",
          column: "review",
          auto_release: false,
        });
        expect(yield* flag("review")).toBe(0);
        expect(yield* flag("done")).toBe(1);
      }),
    ));

  test("TC-COL-007 remove an empty column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const before = yield* nonColumnSnapshot();
        yield* boards.removeColumn({ board: "LPF1", column: "review" });
        expect(yield* nonColumnSnapshot()).toEqual(before);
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
        const boards = yield* Boards;
        const before = yield* snapshot();
        yield* expectError(
          boards.removeColumn({ board: "LPF1", column: "todo" }),
          "column_not_empty",
          { exit: 25 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-COL-008 archived tickets count as holding tickets (OQ-8)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        yield* tickets.archive({ id: "LPF1-2" });
        yield* tickets.archive({ id: "LPF1-3" });
        const before = yield* snapshot();
        yield* expectError(
          boards.removeColumn({ board: "LPF1", column: "todo" }),
          "column_not_empty",
          { exit: 25 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-COL-009 remove a column with a target moves the tickets", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        // Compute the expected order from the pre-move ranks: target tickets
        // first (in their rank order), then the moved tickets in their old order.
        const targetBefore = yield* rawSql(
          "select id from tickets where column_id='backlog' and board_id='LPF1' order by rank",
        );
        const sourceBefore = yield* rawSql(
          "select id from tickets where column_id='todo' and board_id='LPF1' order by rank",
        );
        const expected = [
          ...targetBefore.map((r) => r.id as string),
          ...sourceBefore.map((r) => r.id as string),
        ];
        yield* boards.removeColumn({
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
        expect(order.map((r) => r.id)).toEqual(expected);
      }),
    ));

  test("TC-COL-009 auto-release: moving into an auto_release target releases claims", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        yield* claimAs("LPF1-2", "agent-a");
        yield* boards.removeColumn({
          board: "LPF1",
          column: "todo",
          move_to: "done",
        });
        expect(yield* ticketColumn("LPF1-2")).toBe("done");
        expect(yield* ticketColumn("LPF1-3")).toBe("done");
        expect(
          yield* rawSql("select * from claims where ticket_id = 'LPF1-2'"),
        ).toEqual([]);
        const log = yield* rawSql(
          "select action, holder, performed_by from claim_log where ticket_id = 'LPF1-2' and action = 'auto-release'",
        );
        expect(log).toEqual([
          {
            action: "auto-release",
            holder: "agent-a",
            performed_by: "agent-a",
          },
        ]);
      }),
    ));

  test("TC-COL-009 atomic: a fault part-way leaves everything as before", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const before = yield* snapshot();
        yield* expectFault(
          boards.removeColumn({
            board: "LPF1",
            column: "todo",
            move_to: "backlog",
          }),
        );
        expect(yield* snapshot()).toEqual(before);
      }),
      { fault: "columns.remove.after-some-moved" },
    ));

  test("TC-COL-010 remove with a bad target", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const before = yield* snapshot();
        yield* expectError(
          boards.removeColumn({
            board: "LPF1",
            column: "todo",
            move_to: "todo",
          }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
        yield* expectError(
          boards.removeColumn({
            board: "LPF1",
            column: "todo",
            move_to: "nope",
          }),
          "column_not_found",
          { exit: 12 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-COL-016 duplicate column name or ID", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const boards = yield* Boards;
        const before = yield* snapshot(["columns"]);
        yield* expectError(
          boards.addColumn({ board: "LPF1", name: "Todo" }),
          "column_exists",
          { exit: 6 },
        );
        expect(yield* snapshot(["columns"])).toEqual(before);
        // Names compare ignoring case only: "To-Do" has a different id (to-do).
        yield* boards.addColumn({ board: "LPF1", name: "To-Do" });
        expect(yield* ids("LPF1")).toContain("to-do");
        const withToDo = yield* snapshot(["columns"]);
        yield* expectError(
          boards.addColumn({ board: "LPF1", name: "TODO" }),
          "column_exists",
          { exit: 6 },
        );
        expect(yield* snapshot(["columns"])).toEqual(withToDo);
        yield* expectError(
          boards.renameColumn({
            board: "LPF1",
            column: "review",
            name: "Todo",
          }),
          "column_exists",
          { exit: 6 },
        );
        expect(yield* snapshot(["columns"])).toEqual(withToDo);
        // The primary key (board_id, id) rejects a raw duplicate.
        const dup = yield* Effect.exit(
          rawSql(
            "insert into columns (board_id, id, name, position, auto_release) values ('LPF1','todo','x',99,0)",
          ),
        );
        expect(dup._tag).toBe("Failure");
      }),
    ));

  test("TC-COL-017 unknown column ID in column operations and moves", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        const calls = [
          tickets.move({ id: "LPF1-1", column: "nope" }),
          boards.renameColumn({ board: "LPF1", column: "nope", name: "X" }),
          boards.reorderColumn({ board: "LPF1", column: "nope", position: 0 }),
          boards.setColumnFlags({
            board: "LPF1",
            column: "nope",
            auto_release: true,
          }),
          boards.removeColumn({ board: "LPF1", column: "nope" }),
        ];
        for (const c of calls) {
          yield* expectError(c, "column_not_found", { exit: 12 });
          expect(yield* snapshot()).toEqual(before);
        }
      }),
    ));

  test("TC-COL-018 column operations follow the board rule", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const boards = yield* Boards;
        const lpf = yield* rawSql(
          "select * from columns where board_id='LPF1'",
        );
        yield* expectError(
          boards.addColumn({ name: "Extra" }),
          "board_required",
          { exit: 3 },
        );
        yield* expectError(
          boards.addColumn({ board: "ZZZ9", name: "Extra" }),
          "board_not_found",
          { exit: 10 },
        );
        yield* boards.addColumn({ board: "OT1", name: "Extra" });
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
        const boards = yield* Boards;
        const all = (b: string) =>
          rawSql("select * from columns where board_id = ?", [b]);
        const lpf = yield* all("LPF1");
        const ot = yield* all("OT1");
        yield* boards.addColumn({ board: "LPF1", name: "QA" });
        expect(yield* all("OT1")).toEqual(ot);
        const lpf2 = yield* all("LPF1");
        yield* boards.renameColumn({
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
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        const create = () =>
          tickets
            .create({ board: "LPF1", title: "t" })
            .pipe(Effect.flatMap((t) => ticketColumn(t.id)));
        expect(yield* create()).toBe("backlog");
        yield* boards.renameColumn({
          board: "LPF1",
          column: "backlog",
          name: "Inbox",
        });
        expect(yield* create()).toBe("backlog");
        yield* boards.reorderColumn({
          board: "LPF1",
          column: "todo",
          position: 0,
        });
        expect(yield* create()).toBe("todo");
        yield* boards.removeColumn({
          board: "LPF1",
          column: "todo",
          move_to: "backlog",
        });
        // OQ-6: the first column by position.
        const first = (yield* ids("LPF1"))[0];
        expect(yield* create()).toBe(first as string);
      }),
    ));

  test("TC-COL-023 remove a column holding an archived ticket keeps rank -1 (OQ-55)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        yield* tickets.archive({ id: "LPF1-2" });
        yield* boards.removeColumn({
          board: "LPF1",
          column: "todo",
          move_to: "backlog",
        });
        const rows = (yield* rawSql(
          "select id, rank, archived from tickets where board_id = 'LPF1' and column_id = 'backlog' order by rank, id",
        )) as { id: string; rank: string; archived: number }[];
        expect(rows.find((r) => r.id === "LPF1-2")).toMatchObject({
          rank: "-1",
          archived: 1,
        });
        expect(rows.filter((r) => r.archived === 0).map((r) => r.id)).toEqual([
          "LPF1-1",
          "LPF1-3",
        ]);
      }),
    ));

  test("TC-COL-022 removing the last column fails with invalid_input (OQ-54)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const boards = yield* Boards;
        // Remove four of the five default columns, leaving only one.
        for (const column of ["backlog", "todo", "in-progress", "done"])
          yield* boards.removeColumn({ board: "LPF1", column });
        const before = yield* snapshot();
        yield* expectError(
          boards.removeColumn({ board: "LPF1", column: "review" }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-COL-021 reorderColumn placement rules", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const boards = yield* Boards;
        yield* boards.reorderColumn({
          board: "LPF1",
          column: "done",
          position: 0,
        });
        expect((yield* ids("LPF1"))[0]).toBe("done");

        const bad: [string, Effect.Effect<unknown, unknown, never>, string][] =
          [
            [
              "position out of range",
              boards.reorderColumn({
                board: "LPF1",
                column: "done",
                position: 5,
              }),
              "InvalidInput",
            ],
            [
              "before and after together",
              boards.reorderColumn({
                board: "LPF1",
                column: "done",
                before: "review",
                after: "todo",
              }),
              "InvalidInput",
            ],
            [
              "unknown anchor",
              boards.reorderColumn({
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
        yield* boards.reorderColumn({
          board: "LPF1",
          column: "done",
          before: "todo",
        });
        const order = yield* ids("LPF1");
        expect(order.indexOf("done")).toBe(order.indexOf("todo") - 1);
      }),
    ));
});
