import { describe, expect, test } from "bun:test";
import { Effect, Result } from "effect";
import { TestClock } from "effect/testing";
import { effect } from "reylo/effect";
import { appendClaimLog, claimTicket } from "../../src/queries/generated.ts";
import {
  addColumnVia,
  newTicket,
  rawSql,
  seedF1,
  seedF2,
  snapshot,
  T0,
  withCore,
} from "../support/index.ts";

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

describe("schema", () => {
  test("TC-DATA-003 the first migration creates the ten tables and five indexes", async () => {
    const rows = await withCore(
      rawSql<{ name: string; type: string; sql: string }>(
        "select name, type, sql from sqlite_master where name not like 'sqlite_%' and name != 'effect_sql_migrations'",
      ),
    );
    const tables = rows.filter((r) => r.type === "table");
    expect(tables.map((t) => t.name).sort()).toEqual(
      [
        "board_id_counters",
        "boards",
        "claim_log",
        "claims",
        "columns",
        "links",
        "reltypes",
        "tags",
        "ticket_bodies",
        "tickets",
      ].sort(),
    );
    for (const t of tables) expect(t.sql).toMatch(/STRICT\s*$/);
    expect(
      rows
        .filter((r) => r.type === "index")
        .map((r) => r.name)
        .sort(),
    ).toEqual(
      [
        "claim_log_ticket",
        "columns_board_position",
        "links_to",
        "tags_board_tag",
        "tickets_board_column_rank",
      ].sort(),
    );
  });

  test("TC-DATA-004 STRICT rejects a wrong type", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        const a = yield* Effect.result(
          rawSql("update tickets set rev = 'five'"),
        );
        const b = yield* Effect.result(
          rawSql("update boards set next_number = 'five'"),
        );
        return { a, b, before, after: yield* snapshot() };
      }),
    );
    expect(Result.isFailure(r.a)).toBe(true);
    expect(Result.isFailure(r.b)).toBe(true);
    if (Result.isFailure(r.a)) expect(r.a.failure._tag).toBe("SqlError");
    expect(r.after).toEqual(r.before);
  });

  test("TC-DATA-017 timestamps are UTC ISO 8601 and sort as text", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* effect(claimTicket, {
          ticket_id: "LPF1-1",
          holder: "agent-a",
          now: T0,
        });
        yield* effect(appendClaimLog, {
          ticket_id: "LPF1-1",
          action: "claim",
          holder: "agent-a",
          performed_by: "agent-a",
          at: T0,
        });
        yield* TestClock.adjust("1 second");
        yield* newTicket("LPF1", "Later");
        yield* TestClock.adjust("1 second");
        yield* newTicket("LPF1", "Later still");
        const tickets = yield* rawSql<{
          id: string;
          created: string;
          updated: string;
        }>("select id, created, updated from tickets order by created");
        const claims = yield* rawSql<{ claimed_at: string }>(
          "select claimed_at from claims",
        );
        const log = yield* rawSql<{ at: string }>("select at from claim_log");
        const boards = yield* rawSql<{ created: string }>(
          "select created from boards",
        );
        return { tickets, claims, log, boards };
      }),
    );
    const all = [
      ...r.tickets.flatMap((t) => [t.created, t.updated]),
      ...r.claims.map((c) => c.claimed_at),
      ...r.log.map((l) => l.at),
      ...r.boards.map((b) => b.created),
    ];
    for (const ts of all) expect(ts).toMatch(ISO);
    // Order by `created` alone: two tickets created one second apart must come
    // out in that order by timestamp text. The four seeded tickets share one
    // timestamp, so only the last two positions are fixed by `created`.
    expect(r.tickets.map((t) => t.id).sort()).toEqual([
      "LPF1-1",
      "LPF1-2",
      "LPF1-3",
      "LPF1-4",
      "LPF1-5",
      "LPF1-6",
    ]);
    expect(r.tickets.slice(-2).map((t) => t.id)).toEqual(["LPF1-5", "LPF1-6"]);
    expect(r.tickets[r.tickets.length - 1]?.created).toBe(
      "2026-12-18T10:00:02Z",
    );
  });

  test("TC-DATA-018 booleans are stored as 0 or 1", async () => {
    const rows = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        let i = 0;
        for (const done of [false, true])
          for (const auto_release of [false, true])
            yield* addColumnVia("LPF1", `Extra ${i++}`, { done, auto_release });
        return yield* rawSql<{
          done: number;
          auto_release: number;
          t1: string;
          t2: string;
        }>(
          "select done, auto_release, typeof(done) as t1, typeof(auto_release) as t2 from columns",
        );
      }),
    );
    expect(rows.length).toBeGreaterThanOrEqual(9);
    for (const r of rows) {
      expect([0, 1]).toContain(r.done);
      expect([0, 1]).toContain(r.auto_release);
      expect(r.t1).toBe("integer");
      expect(r.t2).toBe("integer");
    }
  });
});
