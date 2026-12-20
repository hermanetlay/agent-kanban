import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Links } from "../../src/core/index.ts";
import {
  expectError,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  withCore,
} from "../support/index.ts";

const types = (board: string) =>
  rawSql("select id, inverse, blocking from reltypes where board_id = ?", [
    board,
  ]);

describe("relationship types", () => {
  test("TC-RTY-001 default relationship types", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const rows = yield* types("LPF1");
        const by = Object.fromEntries(rows.map((r) => [r.id, r]));
        expect(Object.keys(by).sort()).toEqual([
          "blocking",
          "blocks",
          "depends-on",
          "relates-to",
        ]);
        expect(by["depends-on"]?.inverse).toBe("blocks");
        expect(by.blocks?.inverse).toBe("depends-on");
        expect(by["relates-to"]?.inverse).toBe("relates-to");
        // OQ-20: only depends-on is blocking.
        expect(rows.filter((r) => r.blocking === 1).map((r) => r.id)).toEqual([
          "depends-on",
        ]);
        const listed = yield* Boards.listRelTypes("LPF1");
        expect(listed).toHaveLength(rows.length);
      }),
    ));

  test("TC-RTY-002 add a custom blocking type", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Boards.addRelType({
          board: "LPF1",
          id: "needs",
          inverse: "needed-by",
          blocking: true,
        });
        yield* Links.link({ from: "LPF1-2", type: "needs", to: "LPF1-1" });
        const rows = yield* rawSql(
          "select * from links where from_ticket = 'LPF1-2'",
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          from_ticket: "LPF1-2",
          type: "needs",
          to_ticket: "LPF1-1",
        });
        yield* expectError(
          Links.link({ from: "LPF1-1", type: "needs", to: "LPF1-2" }),
          "cycle_detected",
          22,
        );
      }),
    ));

  test("TC-RTY-003 add a symmetric type", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Boards.addRelType({
          board: "LPF1",
          id: "pairs-with",
          inverse: "pairs-with",
        });
        const row = (yield* types("LPF1")).find((r) => r.id === "pairs-with");
        expect(row?.inverse).toBe("pairs-with");
        yield* Links.link({ from: "LPF1-1", type: "pairs-with", to: "LPF1-2" });
        yield* Links.link({ from: "LPF1-2", type: "pairs-with", to: "LPF1-1" });
        const links = yield* rawSql(
          "select * from links where type='pairs-with'",
        );
        expect(links).toHaveLength(1);
      }),
    ));

  test("TC-RTY-004 remove a type", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* Boards.addRelType({
          board: "LPF1",
          id: "needs",
          inverse: "needed-by",
        });
        yield* Boards.removeRelType({ board: "LPF1", id: "needs" });
        expect((yield* types("LPF1")).map((r) => r.id)).not.toContain("needs");
      }),
    ));
  test.todo(
    "TC-RTY-004 removing a type in use by a link fails with reltype_in_use (exit 26), errors.md §2",
  );

  test("TC-RTY-005 types are per board", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* Boards.addRelType({
          board: "OT1",
          id: "needs",
          inverse: "needed-by",
        });
        expect((yield* types("OT1")).map((r) => r.id)).toContain("needs");
        expect((yield* types("LPF1")).map((r) => r.id)).not.toContain("needs");
      }),
    ));

  test("TC-RTY-006 the board rule applies to type commands", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* expectError(Boards.listRelTypes(undefined), "board_required", 3);
      }),
    ));
});
