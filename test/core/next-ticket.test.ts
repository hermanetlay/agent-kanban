import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Links, Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  newTicket,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  withCore,
} from "../support/index.ts";

type NextInput = { board?: string; column?: string; tags?: string[] };

// next_ticket is scoped to one column (decided 2026-12-20): the column is an input.
const next = (input: NextInput = { board: "LPF1", column: "todo" }) =>
  Effect.gen(function* () {
    const q = yield* Query;
    const t = (yield* q.nextTicket(input)) as { id: string } | null;
    return t?.id ?? null;
  });

describe("next_ticket", () => {
  test("TC-QRY-013 returns the top eligible ticket of the column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        expect(yield* next()).toBe("LPF1-2");
        expect(yield* next({ board: "LPF1", column: "backlog" })).toBe(
          "LPF1-1",
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-QRY-014 skips claimed tickets, fresh or stale", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        yield* TestClock.adjust("40 minutes");
        expect(yield* next()).toBe("LPF1-3");
        yield* claimAs("LPF1-3", "agent-b");
        expect(yield* next()).toBeNull();
      }),
    ));

  test("TC-QRY-015 skips archived tickets", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.archive({ id: "LPF1-2" });
        expect(yield* next()).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-016 only the named column is considered", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const q = yield* Query;
        // LPF1-1 (backlog) is first on the board, but todo is asked for.
        expect(yield* next()).toBe("LPF1-2");
        expect(yield* next({ board: "LPF1", column: "in-progress" })).toBe(
          "LPF1-4",
        );
        expect(yield* next({ board: "LPF1", column: "review" })).toBeNull();
        yield* expectError(
          q.nextTicket({ board: "LPF1", column: "nope" }),
          "column_not_found",
        );
        yield* expectError(q.nextTicket({ board: "LPF1" }), "invalid_input", 2);
      }),
    ));

  test("TC-QRY-017 skips a ticket with an unfinished blocker", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-4" });
        expect(yield* next()).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-018 moving a blocker to another column does not finish it", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-4" });
        yield* tickets.move({ id: "LPF1-4", column: "done" });
        expect(yield* next()).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-018 two blockers: not returned until both are archived", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-1" });
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-4" });
        yield* tickets.archive({ id: "LPF1-4" });
        expect(yield* next()).toBe("LPF1-3");
        yield* tickets.archive({ id: "LPF1-1" });
        expect(yield* next()).toBe("LPF1-2");
      }),
    ));

  test("TC-QRY-019 non-blocking links and the blocker side do not block", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-2", type: "relates-to", to: "LPF1-4" });
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-2" });
        // LPF1-2 is only related to LPF1-4, and is the blocker of LPF1-3.
        expect(yield* next()).toBe("LPF1-2");
        yield* claimAs("LPF1-2", "agent-a");
        // LPF1-3 waits on LPF1-2, which is claimed but not archived.
        expect(yield* next()).toBeNull();
      }),
    ));

  test("TC-QRY-020 a chain of dependencies", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-3" });
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-4" });
        expect(yield* next()).toBeNull();
        expect(yield* next({ board: "LPF1", column: "in-progress" })).toBe(
          "LPF1-4",
        );
      }),
    ));

  test("TC-QRY-021 archived or purged blocker", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-4" });
        expect(yield* next()).toBe("LPF1-3");
        // Decided 2026-12-20: a blocker stops blocking once it is archived.
        yield* tickets.archive({ id: "LPF1-4" });
        expect(yield* next()).toBe("LPF1-2");
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        yield* claimAs("LPF1-2", "agent-a");
        expect(yield* next()).toBeNull();
        // A purge removes the blocker's links.
        yield* tickets.purge({ id: "LPF1-1" });
        expect(yield* next()).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-022 tags filter", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.update({ id: "LPF1-1", tags_add: ["ui"] });
        yield* tickets.update({ id: "LPF1-2", tags_add: ["api"] });
        yield* tickets.update({ id: "LPF1-3", tags_add: ["db"] });
        const todo = (tags: string[]) =>
          next({ board: "LPF1", column: "todo", tags });
        expect(yield* todo(["api"])).toBe("LPF1-2");
        expect(yield* todo(["db", "api"])).toBe("LPF1-2");
        expect(yield* todo(["db"])).toBe("LPF1-3");
        // LPF1-1 has `ui` but is in backlog, not todo.
        expect(yield* todo(["ui"])).toBeNull();
        expect(yield* todo(["zz"])).toBeNull();
        // OQ-12: an empty list is no filter.
        expect(yield* todo([])).toBe("LPF1-2");
      }),
    ));

  test("TC-QRY-023 nothing to do returns null", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        expect(yield* next()).toBeNull();
        // Add F2's tickets on the same board instead of calling seedF2(),
        // which would try to create LPF1 a second time.
        yield* newTicket("LPF1", "One", "backlog");
        yield* newTicket("LPF1", "Two", "todo");
        yield* newTicket("LPF1", "Three", "todo");
        yield* newTicket("LPF1", "Four", "in-progress");
        for (const n of [2, 3]) yield* claimAs(`LPF1-${n}`, "agent-a");
        expect(yield* next()).toBeNull();
      }),
    ));

  test("TC-QRY-024 board rule on next_ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const q = yield* Query;
        yield* expectError(
          q.nextTicket({ column: "backlog" }),
          "board_required",
          3,
        );
        expect(yield* next({ board: "OT1", column: "backlog" })).toBe("OT1-1");
      }),
    ));

  test("TC-QRY-025 next_ticket takes no holder", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        const before = yield* snapshot();
        const a = yield* next();
        const b = yield* next();
        const c = yield* next({ board: "LPF1", column: "todo", tags: [] });
        expect(a).toBe("LPF1-3");
        expect(b).toBe(a);
        expect(c).toBe(a);
        expect(yield* snapshot()).toEqual(before);
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(1);
      }),
    ));

  test("TC-QRY-026 rank within the column decides the result", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.move({ id: "LPF1-3", before: "LPF1-2" });
        expect(yield* next()).toBe("LPF1-3");
      }),
    ));

  test("TC-QRY-027 skipped tickets stay in their positions", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const q = yield* Query;
        yield* claimAs("LPF1-2", "agent-a");
        const ranksBefore = yield* rawSql(
          "SELECT id, rank FROM tickets ORDER BY id",
        );
        expect(yield* next()).toBe("LPF1-3");
        const page = (yield* q.list({ board: "LPF1", column: "todo" })) as {
          tickets: { id: string }[];
        };
        expect(page.tickets[0]?.id).toBe("LPF1-2");
        expect(
          yield* rawSql("SELECT id, rank FROM tickets ORDER BY id"),
        ).toEqual(ranksBefore);
      }),
    ));
});
