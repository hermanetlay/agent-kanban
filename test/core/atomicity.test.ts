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
} from "../support/index.ts";

describe("atomicity", () => {
  test("TC-CONC-006 a failed create leaves no ticket without a body", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        yield* expectFault(tickets.create({ board: "LPF1", title: "x" }));
        expect(yield* snapshot()).toEqual(before);
        expect(
          yield* rawSql("SELECT 1 FROM tickets WHERE title = 'x'"),
        ).toHaveLength(0);
      }),
      // seedF2 creates 4 tickets (each checks after-ticket-insert); target is 5th.
      { fault: { point: "tickets.create.after-ticket-insert", nth: 5 } },
    ));

  test.each([
    // The two setup updates above each check tickets.update.after-body during
    // seeding; the target update is the 3rd check. Other points are untouched
    // by seeding/setup, so they fire on their 1st check.
    ["update", "tickets.update.after-body", 3],
    ["purge", "tickets.purge.after-body-delete", 1],
    ["tag delete", "tags.delete.after-first-ticket", 1],
  ] as const)(
    "TC-CONC-007 a failed %s leaves nothing visible",
    (name, point, nth) =>
      withCore(
        Effect.gen(function* () {
          yield* seedF2();
          const tickets = yield* Tickets;
          const tags = yield* Tags;
          yield* tickets.update({ id: "LPF1-1", tags_add: ["a"] });
          yield* tickets.update({ id: "LPF1-2", tags_add: ["b"] });
          const before = yield* snapshot();
          const op =
            name === "update"
              ? tickets.update({ id: "LPF1-1", title: "new", body: "new body" })
              : name === "purge"
                ? tickets.purge({ id: "LPF1-1" })
                : tags.delete({ tag: "a", replace_with: "b", board: "LPF1" });
          yield* expectFault(op);
          expect(yield* snapshot()).toEqual(before);
        }),
        { fault: { point, nth } },
      ),
  );

  test.each([
    // seedF2 creates one board through Boards.create, which checks
    // boards.create.after-board-row; the target board create is the 2nd check.
    ["board create", "boards.create.after-board-row", 2],
    ["board delete", "boards.delete.midway", 1],
    ["column removal", "columns.remove.after-some-moved", 1],
  ] as const)(
    "TC-CONC-008 a failed %s leaves nothing visible",
    (name, point, nth) =>
      withCore(
        Effect.gen(function* () {
          yield* seedF2();
          const boards = yield* Boards;
          const before = yield* snapshot();
          const op =
            name === "board create"
              ? boards.create({ name: "New Board" })
              : name === "board delete"
                ? boards.delete({ board: "LPF1" })
                : boards.removeColumn({
                    board: "LPF1",
                    column: "todo",
                    move_to: "backlog",
                  });
          yield* expectFault(op);
          expect(yield* snapshot()).toEqual(before);
        }),
        { fault: { point, nth } },
      ),
  );

  test("TC-CONC-009 a failed auto-release move", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-4", "agent-a");
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        yield* expectFault(tickets.move({ id: "LPF1-4", column: "done" }));
        expect(yield* snapshot()).toEqual(before);
        expect((yield* tickets.get({ id: "LPF1-4" })).column).toBe(
          "in-progress",
        );
      }),
      { fault: "tickets.move.after-claim-delete" },
    ));

  test("TC-CONC-010 a failed board release", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        for (const id of ["LPF1-2", "LPF1-3", "LPF1-4"])
          yield* claimAs(id, "agent-c");
        const claims = yield* Claims;
        const before = yield* snapshot();
        yield* expectFault(
          claims.releaseBoard({ board: "LPF1", holder: "agent-c" }),
        );
        expect(yield* snapshot()).toEqual(before);
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(3);
      }),
      { fault: "claims.releaseBoard.after-second" },
    ));
});
