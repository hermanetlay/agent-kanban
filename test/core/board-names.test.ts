import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Tickets } from "../../src/core/index.ts";
import { seedF2, snapshot, withCore } from "../support/index.ts";

describe("board names", () => {
  test("TC-BRD-024 board name rules", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const before = yield* snapshot();
        // OQ-3, OQ-18: empty, blank, non-ASCII, slash, digits only, over 100.
        for (const name of [
          "",
          "   ",
          "Café",
          "A/B",
          "2024",
          "x".repeat(101),
        ]) {
          const e = yield* Effect.flip(boards.create({ name }));
          expect(e).toMatchObject({ _tag: "InvalidInput" });
          expect(yield* snapshot()).toEqual(before);
        }
        const ok = (yield* boards.create({
          name: "Learning-Platform_FE 2",
        })) as {
          board_id: string;
        };
        expect(ok.board_id).toBe("LPF1");
        // 100 characters is the limit and is allowed.
        const max = (yield* boards.create({ name: "x".repeat(100) })) as {
          board_id: string;
        };
        expect(max.board_id).toBeTruthy();
      }),
    ));

  test("TC-BRD-026 names and IDs ignore case", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        const e = yield* Effect.flip(
          boards.create({ name: "learning platform fe" }),
        );
        expect(e).toMatchObject({ _tag: "BoardExists", board_id: "LPF1" });
        const t = (yield* tickets.get({ id: "lpf1-1" })) as { id: string };
        expect(t.id).toBe("LPF1-1");
        expect(yield* boards.resolve({ board: "lpf1" })).toBe("LPF1");
      }),
    ));
});
