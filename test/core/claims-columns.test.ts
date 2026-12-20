import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectFault,
  rawSql,
  seedF2,
  snapshot,
  withCore,
} from "../support/index.ts";

const claimRow = (id: string) =>
  rawSql("select * from claims where ticket_id = ?", [id]);
const logRows = (id: string) =>
  rawSql("select * from claim_log where ticket_id = ? order by id", [id]);

describe("claims and flagged columns", () => {
  test("TC-COL-011 auto-release on a move into a flagged column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* claimAs("LPF1-4", "agent-a");
        yield* tickets.move({ id: "LPF1-4", column: "done" });
        expect(yield* claimRow("LPF1-4")).toEqual([]);
        const log = (yield* logRows("LPF1-4")).filter(
          (r) => r.action === "auto-release",
        );
        expect(log).toHaveLength(1);
        expect(log[0]?.holder).toBe("agent-a");
        // OQ-10: performed_by is the former holder.
        expect(log[0]?.performed_by).toBe("agent-a");
        const [t] = yield* rawSql("select rev from tickets where id='LPF1-4'");
        expect(t?.rev).toBe(1);
      }),
    ));

  test("TC-COL-011 atomic: a fault after the claim delete changes nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* claimAs("LPF1-4", "agent-a");
        const before = yield* snapshot();
        yield* expectFault(tickets.move({ id: "LPF1-4", column: "done" }));
        expect(yield* snapshot()).toEqual(before);
        const [t] = yield* rawSql(
          "select column_id from tickets where id='LPF1-4'",
        );
        expect(t?.column_id).toBe("in-progress");
        expect(yield* claimRow("LPF1-4")).toHaveLength(1);
      }),
      { fault: "tickets.move.after-claim-delete" },
    ));

  test("TC-COL-012 no release on a same-column reorder", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        // Move first, while done has no auto-release, then claim and flag.
        yield* boards.setColumnFlags({
          board: "LPF1",
          column: "done",
          auto_release: false,
        });
        yield* tickets.move({ id: "LPF1-4", column: "done" });
        yield* tickets.move({ id: "LPF1-3", column: "done" });
        yield* claimAs("LPF1-4", "agent-a");
        yield* boards.setColumnFlags({
          board: "LPF1",
          column: "done",
          auto_release: true,
        });
        const logBefore = yield* logRows("LPF1-4");
        yield* tickets.move({ id: "LPF1-4", before: "LPF1-3" });
        expect(yield* claimRow("LPF1-4")).toHaveLength(1);
        expect(yield* logRows("LPF1-4")).toEqual(logBefore);
      }),
    ));

  test("TC-COL-013 setting the flag does not release tickets already in the column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        yield* tickets.move({ id: "LPF1-4", column: "review" });
        yield* claimAs("LPF1-4", "agent-a");
        yield* boards.setColumnFlags({
          board: "LPF1",
          column: "review",
          auto_release: true,
        });
        expect(yield* claimRow("LPF1-4")).toHaveLength(1);
        yield* tickets.move({ id: "LPF1-4", column: "todo" });
        yield* tickets.move({ id: "LPF1-4", column: "review" });
        expect(yield* claimRow("LPF1-4")).toEqual([]);
        const auto = (yield* logRows("LPF1-4")).filter(
          (r) => r.action === "auto-release",
        );
        expect(auto).toHaveLength(1);
      }),
    ));

  test("TC-COL-014 a move into a column without the flag keeps the claim", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* claimAs("LPF1-4", "agent-a");
        for (const column of ["review", "todo"]) {
          yield* tickets.move({ id: "LPF1-4", column });
          expect(yield* claimRow("LPF1-4")).toHaveLength(1);
        }
        const log = yield* logRows("LPF1-4");
        expect(log.map((r) => r.action)).toEqual(["claim"]);
      }),
    ));

  test("TC-COL-015 a move into a flagged column when unclaimed", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.move({ id: "LPF1-4", column: "done" });
        expect(yield* claimRow("LPF1-4")).toEqual([]);
        expect(yield* logRows("LPF1-4")).toEqual([]);
      }),
    ));
});
