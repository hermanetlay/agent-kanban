import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Boards, Claims, Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  T0,
  withCore,
  withFault,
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
  yield* seedF2();
  yield* Claims.claim("LPF1-1", "agent-a"); // claim
  yield* min(1);
  yield* Claims.claim("LPF1-1", "agent-a"); // re-claim
  yield* min(1);
  yield* Claims.release("LPF1-1", "agent-b", true); // force-release
  yield* min(1);
  yield* Claims.claim("LPF1-1", "agent-b"); // claim
  yield* min(1);
  yield* Claims.release("LPF1-1", "agent-b"); // release
  yield* min(1);
  yield* Claims.claim("LPF1-1", "agent-a"); // claim
  yield* min(1);
  yield* Boards.setColumnFlags({
    board: "LPF1",
    column: "done",
    auto_release: true,
  });
  yield* Tickets.move("LPF1-1", { column: "done" }); // auto-release
  return yield* Claims.history("LPF1-1");
});

describe("claims", () => {
  test("TC-CLM-001 claim an unclaimed ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        const claims = yield* rawSql("SELECT * FROM claims");
        expect(claims).toHaveLength(1);
        expect(claims[0]).toMatchObject({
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
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        yield* min(5);
        const before = yield* snapshot();
        const err = yield* expectError(
          Claims.claim("LPF1-1", "agent-b"),
          "already_claimed",
          20,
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
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        yield* min(31);
        const err = yield* expectError(
          Claims.claim("LPF1-1", "agent-b"),
          "already_claimed",
          20,
        );
        expect(err).toMatchObject({ holder: "agent-a", stale: true });
      }),
    ));

  test("TC-CLM-004 re-claim by the holder restarts the clock", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        yield* min(29);
        yield* Claims.claim("LPF1-1", "agent-a");
        const t29 = new Date(Date.parse(T0) + 29 * 60_000)
          .toISOString()
          .replace(".000Z", "Z");
        const a = yield* Tickets.get("LPF1-1");
        expect(a.claim?.claimed_at).toBe(t29);
        expect((yield* logRows("LPF1-1")).map((r) => r.action)).toEqual([
          "claim",
          "re-claim",
        ]);
        yield* min(29);
        expect((yield* Tickets.get("LPF1-1")).claim?.stale).toBe(false);
        yield* min(2);
        expect((yield* Tickets.get("LPF1-1")).claim?.stale).toBe(true);
      }),
    ));

  test("TC-CLM-005 the stale boundary", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        const stale = Effect.map(Tickets.get("LPF1-1"), (t) => t.claim?.stale);
        yield* TestClock.adjust("29 minutes 59 seconds");
        expect(yield* stale).toBe(false);
        yield* TestClock.adjust("1 second");
        expect(yield* stale).toBe(false);
        yield* TestClock.adjust("1 second");
        expect(yield* stale).toBe(true);
        // Same boundary with a 10 minute board threshold.
        yield* Boards.setStaleThreshold("LPF1", 10);
        yield* Claims.claim("LPF1-2", "agent-a");
        const stale2 = Effect.map(Tickets.get("LPF1-2"), (t) => t.claim?.stale);
        yield* TestClock.adjust("9 minutes 59 seconds");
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
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        const row = yield* rawSql("SELECT * FROM claims");
        yield* TestClock.adjust("30 days");
        const t = yield* Tickets.get("LPF1-1");
        expect(t.claim).toMatchObject({ holder: "agent-a", stale: true });
        yield* expectError(
          Claims.claim("LPF1-1", "agent-b"),
          "already_claimed",
          20,
        );
        expect(yield* rawSql("SELECT * FROM claims")).toEqual(row);
      }),
    ));

  test("TC-CLM-007 staleness is computed on read, not stored", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        const before = yield* snapshot();
        const dv = yield* rawSql("PRAGMA data_version");
        yield* TestClock.adjust("1 hour");
        const page = yield* Query.list({ board: "LPF1", stale: true });
        expect(page.tickets.map((t) => t.id)).toEqual(["LPF1-1"]);
        expect(yield* snapshot()).toEqual(before);
        expect(yield* rawSql("PRAGMA data_version")).toEqual(dv);
      }),
    ));

  test("TC-CLM-008 release by the holder", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        const released = yield* Claims.release("LPF1-1", "agent-a");
        expect(released).toMatchObject({ holder: "agent-a", claimed_at: T0 });
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(0);
        expect((yield* logRows("LPF1-1")).at(-1)?.action).toBe("release");
      }),
    ));

  test("TC-CLM-009 release by someone else without force", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        const before = yield* snapshot();
        yield* expectError(
          Claims.release("LPF1-1", "agent-b"),
          "not_claim_holder",
          21,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-CLM-010 force-release by another agent", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        const released = yield* Claims.release("LPF1-1", "agent-b", true);
        expect(released).toMatchObject({ holder: "agent-a", claimed_at: T0 });
        yield* Claims.claim("LPF1-1", "agent-b");
        const log = yield* logRows("LPF1-1");
        expect(log.map((r) => [r.action, r.holder, r.performed_by])).toEqual([
          ["claim", "agent-a", "agent-a"],
          ["force-release", "agent-a", "agent-b"],
          ["claim", "agent-b", "agent-b"],
        ]);
        // Same again with a stale claim.
        yield* Claims.claim("LPF1-2", "agent-a");
        yield* min(40);
        const r2 = yield* Claims.release("LPF1-2", "agent-b", true);
        expect(r2.holder).toBe("agent-a");
        yield* Claims.claim("LPF1-2", "agent-b");
      }),
    ));

  test("TC-CLM-011 release of a ticket nobody holds", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        // OQ-10: errors.md section 2, not_claimed (27), with and without force.
        yield* expectError(
          Claims.release("LPF1-1", "agent-a"),
          "not_claimed",
          27,
        );
        yield* expectError(
          Claims.release("LPF1-1", "agent-a", true),
          "not_claimed",
          27,
        );
        expect(yield* logRows()).toHaveLength(0);
      }),
    ));

  test("TC-CLM-012 release every claim on a board", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* Claims.claim("LPF1-1", "agent-a");
        yield* Claims.claim("LPF1-2", "agent-b");
        yield* Claims.claim("LPF1-3", "agent-a");
        yield* Claims.claim("OT1-1", "agent-a");
        const otLog = yield* logRows("OT1-1");
        const released = yield* Claims.releaseBoard("LPF1", "agent-c");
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
        yield* seedF2();
        const before = yield* logRows();
        expect(yield* Claims.releaseBoard("LPF1", "agent-a")).toEqual([]);
        expect(yield* logRows()).toEqual(before);
      }),
    ));

  test("TC-CLM-014 release board claims needs the board, even with one board", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        // errors.md section 2: board_required (3) on a one-board store.
        yield* expectError(
          Claims.releaseBoard(undefined, "agent-a"),
          "board_required",
          3,
        );
        yield* Claims.releaseBoard("LPF1", "agent-a");
      }),
    ));

  test("TC-CLM-015 an unknown board on release board claims", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* expectError(
          Claims.releaseBoard("ZZZ9", "agent-a"),
          "board_not_found",
          10,
        );
      }),
    ));

  test("TC-CLM-016 the holder must be non-empty", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        yield* expectError(Claims.claim("LPF1-1", ""), "invalid_input", 2);
        yield* expectError(Claims.release("LPF1-1", ""), "invalid_input", 2);
        yield* expectError(Claims.releaseBoard("LPF1", ""), "invalid_input", 2);
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-CLM-017 claim an unknown ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* expectError(
          Claims.claim("LPF1-99", "agent-a"),
          "ticket_not_found",
          11,
        );
        expect(yield* logRows()).toHaveLength(0);
      }),
    ));

  test("TC-CLM-018 claim an archived ticket, or one in a done column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Tickets.archive("LPF1-2");
        yield* Tickets.move("LPF1-4", { column: "done" });
        // OQ-10: both claims are allowed.
        yield* Claims.claim("LPF1-2", "agent-a");
        yield* Claims.claim("LPF1-4", "agent-a");
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(2);
      }),
    ));

  test("TC-CLM-019 the log has an entry for every change, newest first", () =>
    withCore(
      Effect.gen(function* () {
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
        yield* seedF2();
        yield* claimAs("LPF1-1", "agent-a");
        yield* Claims.release("LPF1-1", "agent-a");
        yield* claimAs("LPF1-2", "agent-a");
        const before = (yield* snapshot(["claim_log"])) as unknown as {
          claim_log: unknown[];
        };
        const steps = [
          Claims.claim("LPF1-3", "agent-b"),
          Claims.claim("LPF1-3", "agent-b"),
          Claims.release("LPF1-3", "agent-a", true),
          Tickets.archive("LPF1-3"),
          Tickets.move("LPF1-2", { column: "done" }),
          Claims.releaseBoard("LPF1", "agent-c"),
          Tickets.purge("LPF1-3"),
        ];
        for (const step of steps) {
          yield* Effect.ignore(step);
          const after = (yield* snapshot(["claim_log"])) as unknown as {
            claim_log: unknown[];
          };
          for (const row of before.claim_log)
            expect(after.claim_log).toContainEqual(row);
        }
      }),
    ));

  test("TC-CLM-022 history of a ticket with no entries", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        expect(yield* Claims.history("LPF1-1")).toEqual([]);
        yield* expectError(Claims.history("LPF1-99"), "ticket_not_found", 11);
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
          yield* seedF2();
          if (held) yield* Claims.claim("LPF1-1", "agent-a");
          const before = yield* snapshot(["claims", "claim_log"]);
          const op =
            kind === "release"
              ? Claims.release("LPF1-1", "agent-a")
              : Claims.claim("LPF1-1", "agent-a");
          const exit = yield* Effect.exit(
            op.pipe(Effect.provide(withFault(point))),
          );
          expect(exit._tag).toBe("Failure");
          expect(yield* snapshot(["claims", "claim_log"])).toEqual(before);
        }),
      ),
    );
  });

  test("TC-CLM-024 claim after a release or force-release by someone else", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-1", "agent-a");
        yield* Claims.release("LPF1-1", "agent-a");
        yield* Claims.claim("LPF1-1", "agent-b");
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
        yield* seedF2();
        // OQ-10: holders match exactly, case included.
        yield* Claims.claim("LPF1-1", "alice@example.com/agent-a");
        yield* Claims.claim("LPF1-2", "Agent-A");
        const rows = yield* rawSql(
          "SELECT ticket_id, holder FROM claims ORDER BY ticket_id",
        );
        expect(rows.map((r) => r.holder)).toEqual([
          "alice@example.com/agent-a",
          "Agent-A",
        ]);
        yield* expectError(
          Claims.claim("LPF1-2", "agent-a"),
          "already_claimed",
          20,
        );
      }),
    ));

  test("TC-CLM-026 archiving does not release a claim", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Claims.claim("LPF1-2", "agent-a");
        yield* Tickets.archive("LPF1-2");
        expect(yield* rawSql("SELECT * FROM claims")).toHaveLength(1);
        const released = yield* Claims.releaseBoard("LPF1", "agent-c");
        expect(released.map((r) => r.ticket_id)).toEqual(["LPF1-2"]);
      }),
    ));

  const claimsFixture = Effect.gen(function* () {
    yield* seedF2();
    yield* Claims.claim("LPF1-2", "agent-a");
    yield* min(40);
    yield* Claims.claim("LPF1-1", "agent-b");
  });
  const nums = (page: { tickets: ReadonlyArray<{ id: string }> }) =>
    page.tickets.map((t) => Number(t.id.split("-")[1])).sort();

  test("TC-CLM-027 claim filter and stale filter", () =>
    withCore(
      Effect.gen(function* () {
        yield* claimsFixture;
        // OQ-34: archived tickets are left out unless asked for.
        expect(
          nums(yield* Query.list({ board: "LPF1", claimed: true })),
        ).toEqual([1, 2]);
        expect(
          nums(yield* Query.list({ board: "LPF1", claimed: false })),
        ).toEqual([3, 4]);
        expect(nums(yield* Query.list({ board: "LPF1", stale: true }))).toEqual(
          [2],
        );
        // A claimed ticket in done is included.
        yield* Tickets.move("LPF1-2", { column: "done" });
        expect(nums(yield* Query.list({ board: "LPF1", stale: true }))).toEqual(
          [2],
        );
        // An archived one is left out unless include_archived.
        yield* Tickets.archive("LPF1-2");
        expect(nums(yield* Query.list({ board: "LPF1", stale: true }))).toEqual(
          [],
        );
        expect(
          nums(
            yield* Query.list({
              board: "LPF1",
              stale: true,
              include_archived: true,
            }),
          ),
        ).toEqual([2]);
      }),
    ));

  test("TC-CLM-028 claim state shows on list and get", () =>
    withCore(
      Effect.gen(function* () {
        yield* claimsFixture;
        const page = yield* Query.list({ board: "LPF1" });
        const t2 = page.tickets.find((t) => t.id === "LPF1-2");
        const t1 = page.tickets.find((t) => t.id === "LPF1-1");
        expect(t2?.claim).toMatchObject({ holder: "agent-a", stale: true });
        expect(t1?.claim).toMatchObject({ holder: "agent-b", stale: false });
        for (const t of page.tickets) {
          expect(t).not.toHaveProperty("description");
          expect(t).not.toHaveProperty("body");
        }
        expect((yield* Tickets.get("LPF1-2")).claim).toMatchObject({
          holder: "agent-a",
          stale: true,
        });
        expect((yield* Tickets.get("LPF1-1")).claim).toMatchObject({
          holder: "agent-b",
          stale: false,
        });
      }),
    ));
});
