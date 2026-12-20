import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Boards, Claims, Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  expectFault,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  T0,
  withCore,
} from "../support/index.ts";

const min = (n: number) => TestClock.adjust(`${n} minutes`);
const logRows = (ticket?: string) =>
  ticket
    ? rawSql("SELECT * FROM claim_log WHERE ticket_id = ? ORDER BY id", [
        ticket,
      ])
    : rawSql("SELECT * FROM claim_log ORDER BY id");

// CLM-019 and CLM-020 share this scenario, newest first at the end.
const runHistoryScenario = Effect.gen(function* () {
  const claims = yield* Claims;
  const tickets = yield* Tickets;
  const boards = yield* Boards;
  const query = yield* Query;
  yield* seedF2();
  yield* claims.claim({ id: "LPF1-1", holder: "agent-a" }); // claim
  yield* min(1);
  yield* claims.claim({ id: "LPF1-1", holder: "agent-a" }); // re-claim
  yield* min(1);
  yield* claims.release({ id: "LPF1-1", holder: "agent-b", force: true }); // force-release
  yield* min(1);
  yield* claims.claim({ id: "LPF1-1", holder: "agent-b" }); // claim
  yield* min(1);
  yield* claims.release({ id: "LPF1-1", holder: "agent-b" }); // release
  yield* min(1);
  yield* claims.claim({ id: "LPF1-1", holder: "agent-a" }); // claim
  yield* min(1);
  yield* boards.setColumnFlags({
    board: "LPF1",
    column: "done",
    auto_release: true,
  });
  yield* tickets.move({ id: "LPF1-1", column: "done" }); // auto-release
  return yield* claims.history({ id: "LPF1-1" });
});

describe("claims", () => {
  test("TC-CLM-001 claim an unclaimed ticket", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const claimRows = yield* rawSql("SELECT * FROM claims");
        expect(claimRows).toHaveLength(1);
        expect(claimRows[0]).toMatchObject({
          ticket_id: "LPF1-1",
          holder: "agent-a",
          claimed_at: T0,
        });
        const log = yield* logRows();
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({
          action: "claim",
          holder: "agent-a",
          performed_by: "agent-a",
          at: T0,
        });
      }),
    ));

  test("TC-CLM-002 claim a ticket held by someone else", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        yield* min(5);
        const before = yield* snapshot();
        const err = yield* expectError(
          claims.claim({ id: "LPF1-1", holder: "agent-b" }),
          "already_claimed",
          { exit: 20 },
        );
        expect(err).toMatchObject({
          holder: "agent-a",
          claimed_at: T0,
          stale: false,
        });
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-CLM-003 the error shows a stale claim as stale", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        yield* min(31);
        const err = yield* expectError(
          claims.claim({ id: "LPF1-1", holder: "agent-b" }),
          "already_claimed",
          { exit: 20 },
        );
        expect(err).toMatchObject({ holder: "agent-a", stale: true });
      }),
    ));

  test("TC-CLM-004 re-claim by the holder restarts the clock", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        yield* min(29);
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const t29 = new Date(Date.parse(T0) + 29 * 60_000)
          .toISOString()
          .replace(".000Z", "Z");
        const a = yield* tickets.get({ id: "LPF1-1" });
        expect(a.claim?.claimed_at).toBe(t29);
        expect((yield* logRows("LPF1-1")).map((r) => r.action)).toEqual([
          "claim",
          "re-claim",
        ]);
        yield* min(29);
        expect((yield* tickets.get({ id: "LPF1-1" })).claim?.stale).toBe(false);
        yield* min(2);
        expect((yield* tickets.get({ id: "LPF1-1" })).claim?.stale).toBe(true);
      }),
    ));

  test("TC-CLM-005 the stale boundary", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const stale = Effect.map(
          tickets.get({ id: "LPF1-1" }),
          (t) => t.claim?.stale,
        );
        yield* TestClock.adjust("1799 seconds");
        expect(yield* stale).toBe(false);
        yield* TestClock.adjust("1 second");
        expect(yield* stale).toBe(false);
        yield* TestClock.adjust("1 second");
        expect(yield* stale).toBe(true);
        // Same boundary with a 10 minute board threshold.
        yield* boards.setStaleThreshold({
          board: "LPF1",
          minutes: 10,
        });
        yield* claims.claim({ id: "LPF1-2", holder: "agent-a" });
        const stale2 = Effect.map(
          tickets.get({ id: "LPF1-2" }),
          (t) => t.claim?.stale,
        );
        yield* TestClock.adjust("599 seconds");
        expect(yield* stale2).toBe(false);
        yield* TestClock.adjust("1 second");
        expect(yield* stale2).toBe(false);
        yield* TestClock.adjust("1 second");
        expect(yield* stale2).toBe(true);
      }),
    ));

  test("TC-CLM-006 a claim never expires", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const row = yield* rawSql("SELECT * FROM claims");
        yield* TestClock.adjust("30 days");
        const t = yield* tickets.get({ id: "LPF1-1" });
        expect(t.claim).toMatchObject({ holder: "agent-a", stale: true });
        yield* expectError(
          claims.claim({ id: "LPF1-1", holder: "agent-b" }),
          "already_claimed",
          { exit: 20 },
        );
        expect(yield* rawSql("SELECT * FROM claims")).toEqual(row);
      }),
    ));

  test("TC-CLM-007 staleness is computed on read, not stored", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const before = yield* snapshot();
        const dv = yield* rawSql("PRAGMA data_version");
        yield* TestClock.adjust("1 hour");
        const page = yield* query.list({ board: "LPF1", stale: true });
        expect(page.tickets.map((t) => t.id)).toEqual(["LPF1-1"]);
        expect(yield* snapshot()).toEqual(before);
        expect(yield* rawSql("PRAGMA data_version")).toEqual(dv);
      }),
    ));

  test("TC-CLM-008 release by the holder", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const released = yield* claims.release({
          id: "LPF1-1",
          holder: "agent-a",
        });
        expect(released).toMatchObject({ holder: "agent-a", claimed_at: T0 });
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(0);
        expect((yield* logRows("LPF1-1")).at(-1)?.action).toBe("release");
      }),
    ));

  test("TC-CLM-009 release by someone else without force", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const before = yield* snapshot();
        yield* expectError(
          claims.release({ id: "LPF1-1", holder: "agent-b" }),
          "not_claim_holder",
          { exit: 21 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-CLM-010 force-release by another agent", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        const released = yield* claims.release({
          id: "LPF1-1",
          holder: "agent-b",
          force: true,
        });
        expect(released).toMatchObject({ holder: "agent-a", claimed_at: T0 });
        yield* claims.claim({ id: "LPF1-1", holder: "agent-b" });
        const log = yield* logRows("LPF1-1");
        expect(log.map((r) => [r.action, r.holder, r.performed_by])).toEqual([
          ["claim", "agent-a", "agent-a"],
          ["force-release", "agent-a", "agent-b"],
          ["claim", "agent-b", "agent-b"],
        ]);
        // Same again with a stale claim.
        yield* claims.claim({ id: "LPF1-2", holder: "agent-a" });
        yield* min(40);
        const r2 = yield* claims.release({
          id: "LPF1-2",
          holder: "agent-b",
          force: true,
        });
        expect(r2.holder).toBe("agent-a");
        yield* claims.claim({ id: "LPF1-2", holder: "agent-b" });
      }),
    ));

  test("TC-CLM-011 release of a ticket nobody holds", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        // OQ-10: errors.md section 2, not_claimed (27), with and without force.
        yield* expectError(
          claims.release({ id: "LPF1-1", holder: "agent-a" }),
          "not_claimed",
          { exit: 27 },
        );
        yield* expectError(
          claims.release({ id: "LPF1-1", holder: "agent-a", force: true }),
          "not_claimed",
          { exit: 27 },
        );
        expect(yield* logRows()).toHaveLength(0);
      }),
    ));

  test("TC-CLM-012 release every claim on a board", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF3();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        yield* claims.claim({ id: "LPF1-2", holder: "agent-b" });
        yield* claims.claim({ id: "LPF1-3", holder: "agent-a" });
        yield* claims.claim({ id: "OT1-1", holder: "agent-a" });
        const otLog = yield* logRows("OT1-1");
        const released = yield* claims.releaseBoard({
          board: "LPF1",
          holder: "agent-c",
        });
        expect(released).toHaveLength(3);
        for (const r of released)
          expect(r).toMatchObject({
            ticket_id: expect.any(String),
            holder: expect.any(String),
            claimed_at: expect.any(String),
          });
        const forced = (yield* rawSql(
          "SELECT * FROM claim_log WHERE action = 'force-release'",
        )) as Array<Record<string, unknown>>;
        expect(forced).toHaveLength(3);
        for (const r of forced) expect(r.performed_by).toBe("agent-c");
        expect(
          (yield* rawSql("SELECT * FROM claims")).map((r) => r.ticket_id),
        ).toEqual(["OT1-1"]);
        expect(yield* logRows("OT1-1")).toEqual(otLog);
      }),
    ));

  // The all-or-nothing release of TC-CLM-012 (fault after the second claim)
  // is tested once, in atomicity.test.ts as TC-CONC-010.

  test("TC-CLM-013 release board claims on a board with none", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        const before = yield* logRows();
        expect(
          yield* claims.releaseBoard({ board: "LPF1", holder: "agent-a" }),
        ).toEqual([]);
        expect(yield* logRows()).toEqual(before);
      }),
    ));

  test("TC-CLM-014 release board claims needs the board, even with one board", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF1();
        // errors.md section 2: board_required (3) on a one-board store.
        yield* expectError(
          claims.releaseBoard({ holder: "agent-a" }),
          "board_required",
          { exit: 3 },
        );
        yield* claims.releaseBoard({ board: "LPF1", holder: "agent-a" });
      }),
    ));

  test("TC-CLM-015 an unknown board on release board claims", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF1();
        yield* expectError(
          claims.releaseBoard({ board: "ZZZ9", holder: "agent-a" }),
          "board_not_found",
          { exit: 10 },
        );
      }),
    ));

  test("TC-CLM-016 the holder must be non-empty", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        const before = yield* snapshot();
        yield* expectError(
          claims.claim({ id: "LPF1-1", holder: "" }),
          "invalid_input",
          { exit: 2 },
        );
        yield* expectError(
          claims.release({ id: "LPF1-1", holder: "" }),
          "invalid_input",
          { exit: 2 },
        );
        yield* expectError(
          claims.releaseBoard({ board: "LPF1", holder: "" }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-CLM-017 claim an unknown ticket", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* expectError(
          claims.claim({ id: "LPF1-99", holder: "agent-a" }),
          "ticket_not_found",
          { exit: 11 },
        );
        expect(yield* logRows()).toHaveLength(0);
      }),
    ));

  test("TC-CLM-018 claim an archived ticket, or one in the Done column", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* tickets.archive({ id: "LPF1-2" });
        yield* tickets.move({ id: "LPF1-4", column: "done" });
        // OQ-10: both claims are allowed.
        yield* claims.claim({ id: "LPF1-2", holder: "agent-a" });
        yield* claims.claim({ id: "LPF1-4", holder: "agent-a" });
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(2);
      }),
    ));

  test("TC-CLM-019 the log has an entry for every change, newest first", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        const history = yield* runHistoryScenario;
        expect(history).toHaveLength(7);
        expect(history.map((h) => h.action)).toEqual([
          "auto-release",
          "claim",
          "release",
          "claim",
          "force-release",
          "re-claim",
          "claim",
        ]);
        for (const h of history)
          expect(h).toMatchObject({
            ticket_id: "LPF1-1",
            action: expect.any(String),
            holder: expect.any(String),
            performed_by: expect.any(String),
            at: expect.any(String),
          });
      }),
    ));

  test("TC-CLM-020 performed_by equals holder except for force-release", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        const history = yield* runHistoryScenario;
        for (const h of history) {
          if (h.action === "force-release")
            expect(h.performed_by).not.toBe(h.holder);
          // OQ-10: auto-release is performed_by the former holder.
          else expect(h.performed_by).toBe(h.holder);
        }
      }),
    ));

  test("TC-CLM-021 the log is append-only", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claimAs("LPF1-1", "agent-a");
        yield* claims.release({ id: "LPF1-1", holder: "agent-a" });
        yield* claimAs("LPF1-2", "agent-a");
        const before = (yield* snapshot(["claim_log"])) as unknown as {
          claim_log: unknown[];
        };
        const steps = [
          claims.claim({ id: "LPF1-3", holder: "agent-b" }),
          claims.claim({ id: "LPF1-3", holder: "agent-b" }),
          claims.release({ id: "LPF1-3", holder: "agent-a", force: true }),
          tickets.archive({ id: "LPF1-3" }),
          tickets.move({ id: "LPF1-2", column: "done" }),
          claims.releaseBoard({ board: "LPF1", holder: "agent-c" }),
          tickets.purge({ id: "LPF1-3" }),
        ];
        const exits: Array<[number, string]> = [];
        for (let i = 0; i < steps.length; i++) {
          const exit = yield* Effect.exit(steps[i]!);
          exits.push([i, exit._tag]);
          const after = (yield* snapshot(["claim_log"])) as unknown as {
            claim_log: unknown[];
          };
          for (const row of before.claim_log)
            expect(after.claim_log).toContainEqual(row);
        }
        // All seven steps in this sequence should succeed so the invariant is exercised across them.
        expect(exits).toEqual(steps.map((_, i) => [i, "Success"]));
        const final = (yield* snapshot(["claim_log"])) as unknown as {
          claim_log: unknown[];
        };
        expect(final.claim_log.length).toBeGreaterThan(before.claim_log.length);
      }),
    ));

  test("TC-CLM-022 history of a ticket with no entries", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        expect(yield* claims.history({ id: "LPF1-1" })).toEqual([]);
        yield* expectError(
          claims.history({ id: "LPF1-99" }),
          "ticket_not_found",
          { exit: 11 },
        );
      }),
    ));

  describe("TC-CLM-023 a claim and its log entry are one transaction", () => {
    test.each([
      ["claims.claim.after-insert", false, "claim"],
      ["claims.release.after-delete", true, "release"],
      ["claims.reclaim.after-update", true, "reclaim"],
    ] as const)("TC-CLM-023 %s", (point, held, kind) =>
      withCore(
        Effect.gen(function* () {
          const claims = yield* Claims;
          const tickets = yield* Tickets;
          const boards = yield* Boards;
          const query = yield* Query;
          yield* seedF2();
          if (held) yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
          const before = yield* snapshot(["claims", "claim_log"]);
          const op =
            kind === "release"
              ? claims.release({ id: "LPF1-1", holder: "agent-a" })
              : claims.claim({ id: "LPF1-1", holder: "agent-a" });
          yield* expectFault(op);
          expect(yield* snapshot(["claims", "claim_log"])).toEqual(before);
        }),
        { fault: point },
      ),
    );
  });

  test("TC-CLM-024 claim after a release or force-release by someone else", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-1", holder: "agent-a" });
        yield* claims.release({ id: "LPF1-1", holder: "agent-a" });
        yield* claims.claim({ id: "LPF1-1", holder: "agent-b" });
        const last = (yield* logRows("LPF1-1")).at(-1);
        expect(last).toMatchObject({
          action: "claim",
          holder: "agent-b",
          performed_by: "agent-b",
        });
      }),
    ));

  test("TC-CLM-025 holder text is stored as given", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        // OQ-10: holders match exactly, case included.
        yield* claims.claim({
          id: "LPF1-1",
          holder: "alice@example.com/agent-a",
        });
        yield* claims.claim({ id: "LPF1-2", holder: "Agent-A" });
        const rows = yield* rawSql(
          "SELECT ticket_id, holder FROM claims ORDER BY ticket_id",
        );
        expect(rows.map((r) => r.holder)).toEqual([
          "alice@example.com/agent-a",
          "Agent-A",
        ]);
        yield* expectError(
          claims.claim({ id: "LPF1-2", holder: "agent-a" }),
          "already_claimed",
          { exit: 20 },
        );
      }),
    ));

  test("TC-CLM-026 archiving does not release a claim", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* seedF2();
        yield* claims.claim({ id: "LPF1-2", holder: "agent-a" });
        yield* tickets.archive({ id: "LPF1-2" });
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(1);
        const released = yield* claims.releaseBoard({
          board: "LPF1",
          holder: "agent-c",
        });
        expect(released.map((r) => r.ticket_id)).toEqual(["LPF1-2"]);
      }),
    ));

  const claimsFixture = Effect.gen(function* () {
    const claims = yield* Claims;

    const tickets = yield* Tickets;

    const boards = yield* Boards;

    const query = yield* Query;
    yield* seedF2();
    // Put LPF1-2 in done while unclaimed, then claim it there: moving a
    // claimed ticket into done would auto-release it (TC-COL-011), but a
    // claim made inside done survives (TC-COL-013) and proves OQ-34's
    // "a claimed ticket in done is included" for the list filters.
    yield* tickets.move({ id: "LPF1-2", column: "done" });
    yield* claims.claim({ id: "LPF1-2", holder: "agent-a" });
    yield* min(40);
    yield* claims.claim({ id: "LPF1-1", holder: "agent-b" });
  });
  const nums = (page: { tickets: ReadonlyArray<{ id: string }> }) =>
    page.tickets.map((t) => Number(t.id.split("-")[1])).sort();

  test("TC-CLM-027 claim filter and stale filter", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* claimsFixture;
        // OQ-34/OQ-55: archived tickets are left out unless archived: true asks for them.
        expect(
          nums(yield* query.list({ board: "LPF1", claimed: true })),
        ).toEqual([1, 2]);
        expect(
          nums(yield* query.list({ board: "LPF1", claimed: false })),
        ).toEqual([3, 4]);
        // LPF1-2 was moved to done and claimed there in the fixture, so the
        // stale filter includes a claimed ticket in done (OQ-34).
        expect(nums(yield* query.list({ board: "LPF1", stale: true }))).toEqual(
          [2],
        );
        expect(yield* tickets.get({ id: "LPF1-2" })).toMatchObject({
          column: "done",
          claim: { holder: "agent-a", stale: true },
        });
        // An archived one is left out of the normal list; archived: true lists only archived.
        yield* tickets.archive({ id: "LPF1-2" });
        expect(nums(yield* query.list({ board: "LPF1", stale: true }))).toEqual(
          [],
        );
        expect(
          nums(
            yield* query.list({
              board: "LPF1",
              stale: true,
              archived: true,
            }),
          ),
        ).toEqual([2]);
      }),
    ));

  test("TC-CLM-028 claim state shows on list and get", () =>
    withCore(
      Effect.gen(function* () {
        const claims = yield* Claims;
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const query = yield* Query;
        yield* claimsFixture;
        const page = yield* query.list({ board: "LPF1" });
        const t2 = page.tickets.find((t) => t.id === "LPF1-2");
        const t1 = page.tickets.find((t) => t.id === "LPF1-1");
        // List summaries carry holder and stale directly (RFC-0004 §4), not
        // the nested claim object that Tickets.get returns.
        expect(t2).toMatchObject({ holder: "agent-a", stale: true });
        expect(t1).toMatchObject({ holder: "agent-b", stale: false });
        for (const t of page.tickets) {
          expect(t).not.toHaveProperty("description");
          expect(t).not.toHaveProperty("body");
        }
        expect((yield* tickets.get({ id: "LPF1-2" })).claim).toMatchObject({
          holder: "agent-a",
          stale: true,
        });
        expect((yield* tickets.get({ id: "LPF1-1" })).claim).toMatchObject({
          holder: "agent-b",
          stale: false,
        });
      }),
    ));
});
