import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Boards, Claims, Links, Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  withCore,
} from "../support/index.ts";

const next = (input: { board?: string; tags?: string[] } = { board: "LPF1" }) =>
  Effect.map(Query.nextTicket(input), (t) => t?.id ?? null);

describe("next_ticket", () => {
  test("TC-QRY-013 returns the top eligible ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        expect(yield* next()).toBe("LPF1-1");
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-QRY-014 skips claimed tickets, fresh or stale", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        yield* TestClock.adjust("40 minutes");
        yield* claimAs("LPF1-1", "agent-b");
        expect(yield* next()).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-015 skips archived tickets", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Tickets.archive("LPF1-1");
        expect(yield* next()).toBe("LPF1-2");
      }),
    ));

  test("TC-QRY-016 skips tickets in a done column, with several done columns", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Boards.addColumn({ board: "LPF1", name: "shipped", done: true });
        yield* Tickets.move("LPF1-1", { column: "shipped" });
        yield* Tickets.move("LPF1-2", { column: "done" });
        const top = yield* next();
        expect(top).not.toBe("LPF1-1");
        expect(top).not.toBe("LPF1-2");
        expect(top).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-017 skips a ticket with an unfinished blocker", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-4" });
        expect(yield* next()).toBe("LPF1-2");
      }),
    ));

  test("TC-QRY-018 a ticket becomes eligible when its blocker is done", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-4" });
        yield* Tickets.move("LPF1-4", { column: "done" });
        expect(yield* next()).toBe("LPF1-1");
      }),
    ));

  test("TC-QRY-018 two blockers: not returned until both are done", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-3" });
        yield* Links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-4" });
        yield* Tickets.move("LPF1-4", { column: "done" });
        expect(yield* next()).toBe("LPF1-2");
        yield* Tickets.move("LPF1-3", { column: "done" });
        expect(yield* next()).toBe("LPF1-1");
      }),
    ));

  test("TC-QRY-019 non-blocking links and the blocker side do not block", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Links.link({ from: "LPF1-1", type: "relates-to", to: "LPF1-4" });
        yield* Links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-3" });
        const order: Array<string | null> = [];
        for (let i = 0; i < 4; i++) {
          const id = yield* next();
          order.push(id);
          if (id) yield* claimAs(id, "agent-a");
        }
        expect(order[0]).toBe("LPF1-1");
        // LPF1-2 waits on LPF1-3, so LPF1-3 comes first.
        expect(order.indexOf("LPF1-3")).toBeLessThan(order.indexOf("LPF1-2"));
      }),
    ));

  test("TC-QRY-020 a chain of dependencies", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-2" });
        yield* Links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-3" });
        // LPF1-3 sits behind LPF1-2 in rank; the result follows from blockers.
        expect(yield* next()).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-021 archived or purged blocker", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-4" });
        yield* Tickets.archive("LPF1-4");
        // OQ-12: an archived blocker still blocks.
        expect(yield* next()).toBe("LPF1-2");
        yield* Tickets.purge("LPF1-4");
        expect(yield* next()).toBe("LPF1-1");
      }),
    ));

  test("TC-QRY-022 tags filter", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Tickets.update("LPF1-1", { tags_add: ["ui"] });
        yield* Tickets.update("LPF1-2", { tags_add: ["api"] });
        yield* Tickets.update("LPF1-3", { tags_add: ["db"] });
        expect(yield* next({ board: "LPF1", tags: ["api"] })).toBe("LPF1-2");
        expect(yield* next({ board: "LPF1", tags: ["db", "api"] })).toBe(
          "LPF1-2",
        );
        expect(yield* next({ board: "LPF1", tags: ["zz"] })).toBeNull();
        // OQ-12: an empty list is no filter.
        expect(yield* next({ board: "LPF1", tags: [] })).toBe("LPF1-1");
      }),
    ));

  test("TC-QRY-023 nothing to do returns null", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        expect(yield* next()).toBeNull();
        yield* seedF2();
        for (const n of [1, 2, 3, 4]) yield* claimAs(`LPF1-${n}`, "agent-a");
        expect(yield* next()).toBeNull();
      }),
    ));

  test("TC-QRY-024 board rule on next_ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* expectError(Query.nextTicket({}), "board_required", 3);
        expect(yield* next({ board: "OT1" })).toBe("OT1-1");
      }),
    ));

  test("TC-QRY-025 next_ticket takes no holder", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-1", "agent-a");
        const before = yield* snapshot();
        const a = yield* next();
        const b = yield* next();
        const c = yield* next({ board: "LPF1", tags: [] });
        expect(a).toBe("LPF1-2");
        expect(b).toBe(a);
        expect(c).toBe(a);
        expect(yield* snapshot()).toEqual(before);
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(1);
        void Claims;
      }),
    ));

  test("TC-QRY-026 column order decides the result", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Boards.reorderColumn({
          board: "LPF1",
          column: "todo",
          position: 0,
        });
        expect(yield* next()).toBe("LPF1-2");
      }),
    ));

  test("TC-QRY-027 skipped tickets stay in their positions", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-1", "agent-a");
        const ranksBefore = yield* rawSql(
          "SELECT id, rank FROM tickets ORDER BY id",
        );
        yield* next();
        const page = yield* Query.list({ board: "LPF1" });
        expect(page.tickets[0]?.id).toBe("LPF1-1");
        expect(
          yield* rawSql("SELECT id, rank FROM tickets ORDER BY id"),
        ).toEqual(ranksBefore);
      }),
    ));
});
