import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Claims, Tags, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectFault,
  rawSql,
  seedF2,
  snapshot,
  withCore,
  withFault,
} from "../support/index.ts";

describe("atomicity", () => {
  test("TC-CONC-006 a failed create leaves no ticket without a body", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        yield* expectFault(
          Tickets.create({ board: "LPF1", title: "x" }).pipe(
            Effect.provide(withFault("tickets.create.after-ticket-insert")),
          ),
        );
        expect(yield* snapshot()).toEqual(before);
        expect(
          yield* rawSql("SELECT 1 FROM tickets WHERE title = 'x'"),
        ).toHaveLength(0);
      }),
    ));

  test.each([
    ["update", "ticket.update.after-body"],
    ["purge", "tickets.purge.after-body-delete"],
    ["tag merge", "tags.merge.after-first-ticket"],
  ])("TC-CONC-007 a failed %s leaves nothing visible", (name, point) =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Tickets.update("LPF1-1", { tags_add: ["a"] });
        yield* Tickets.update("LPF1-2", { tags_add: ["b"] });
        const before = yield* snapshot();
        const op =
          name === "update"
            ? Tickets.update("LPF1-1", { title: "new", body: "new body" })
            : name === "purge"
              ? Tickets.purge("LPF1-1")
              : Tags.merge("LPF1", "a", "b");
        yield* expectFault(op.pipe(Effect.provide(withFault(point))));
        expect(yield* snapshot()).toEqual(before);
      }),
    ),
  );

  test.each([
    ["board create", "boards.create.after-board-row"],
    ["board delete", "boards.delete.midway"],
    ["column removal", "columns.remove.after-some-moved"],
  ])("TC-CONC-008 a failed %s leaves nothing visible", (name, point) =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        const op =
          name === "board create"
            ? Boards.create({ name: "New Board" })
            : name === "board delete"
              ? Boards.delete("LPF1")
              : Boards.removeColumn({
                  board: "LPF1",
                  column: "todo",
                  move_to: "backlog",
                });
        yield* expectFault(op.pipe(Effect.provide(withFault(point))));
        expect(yield* snapshot()).toEqual(before);
      }),
    ),
  );

  test("TC-CONC-009 a failed auto-release move", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-4", "agent-a");
        const before = yield* snapshot();
        yield* expectFault(
          Tickets.move("LPF1-4", "done").pipe(
            Effect.provide(withFault("tickets.move.after-claim-delete")),
          ),
        );
        expect(yield* snapshot()).toEqual(before);
        expect((yield* Tickets.get("LPF1-4")).column).toBe("in-progress");
      }),
    ));

  test("TC-CONC-010 a failed board release", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        for (const id of ["LPF1-2", "LPF1-3", "LPF1-4"])
          yield* claimAs(id, "agent-c");
        const before = yield* snapshot();
        yield* expectFault(
          Claims.releaseBoard("LPF1", "agent-c").pipe(
            Effect.provide(withFault("claims.releaseBoard.after-second")),
          ),
        );
        expect(yield* snapshot()).toEqual(before);
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(3);
      }),
    ));
});
