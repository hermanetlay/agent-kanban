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
  rawSql("select id, inverse from reltypes where board_id = ?", [board]);

describe("relationship types", () => {
  test("TC-RTY-001 default relationship types", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        yield* seedF1();
        const rows = yield* types("LPF1");
        expect(rows).toEqual([{ id: "blocks", inverse: "is-blocked-by" }]);
        const listed = yield* boards.listRelTypes({ board: "LPF1" });
        expect(listed).toEqual([
          {
            board_id: "LPF1",
            id: "blocks",
            name: "blocks",
            inverse: "is-blocked-by",
          },
        ]);
      }),
    ));

  test("TC-RTY-002 add a custom type and link both directions (a loop succeeds)", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const links = yield* Links;
        yield* seedF2();
        yield* boards.addRelType({
          board: "LPF1",
          id: "implements",
          inverse: "is-implemented-by",
        });
        yield* links.link({ from: "LPF1-2", type: "implements", to: "LPF1-1" });
        yield* links.link({ from: "LPF1-1", type: "implements", to: "LPF1-2" });
        const rows = yield* rawSql(
          "select from_id, type, to_id from links where type = 'implements' order by from_id",
        );
        expect(rows).toEqual([
          { from_id: "LPF1-1", type: "implements", to_id: "LPF1-2" },
          { from_id: "LPF1-2", type: "implements", to_id: "LPF1-1" },
        ]);
      }),
    ));

  test("TC-RTY-003 add a symmetric type", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const links = yield* Links;
        yield* seedF2();
        yield* boards.addRelType({
          board: "LPF1",
          id: "pairs-with",
          inverse: "pairs-with",
        });
        const row = (yield* types("LPF1")).find((r) => r.id === "pairs-with");
        expect(row?.inverse).toBe("pairs-with");
        yield* links.link({ from: "LPF1-1", type: "pairs-with", to: "LPF1-2" });
        yield* links.link({ from: "LPF1-2", type: "pairs-with", to: "LPF1-1" });
        const rows = yield* rawSql(
          "select * from links where type='pairs-with'",
        );
        expect(rows).toHaveLength(1);
      }),
    ));

  test("TC-RTY-004 remove a type", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        yield* seedF1();
        yield* boards.addRelType({
          board: "LPF1",
          id: "needs",
          inverse: "needed-by",
        });
        yield* boards.removeRelType({ board: "LPF1", id: "needs" });
        expect((yield* types("LPF1")).map((r) => r.id)).not.toContain("needs");
      }),
    ));

  test("TC-RTY-004 removing a type in use by a link fails with reltype_in_use (exit 26)", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const links = yield* Links;
        yield* seedF2();
        yield* boards.addRelType({
          board: "LPF1",
          id: "needs",
          inverse: "needed-by",
        });
        yield* links.link({ from: "LPF1-2", type: "needs", to: "LPF1-1" });
        yield* expectError(
          boards.removeRelType({ board: "LPF1", id: "needs" }),
          "reltype_in_use",
          { exit: 26 },
        );
        expect((yield* types("LPF1")).map((r) => r.id)).toContain("needs");
      }),
    ));

  test("TC-RTY-005 types are per board", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        yield* seedF3();
        yield* boards.addRelType({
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
        const boards = yield* Boards;
        yield* seedF3();
        yield* expectError(boards.listRelTypes({}), "board_required", {
          exit: 3,
        });
      }),
    ));
});
