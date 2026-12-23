import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  listArchivedTickets,
  listClaimLog,
  listTicketLinks,
  listTickets,
} from "../../src/queries/generated.ts";
import {
  explainPlan,
  Handle,
  queryText,
  rawSql,
  recordStatements,
  seedF1,
  seedF2,
  seedMany,
  stripSqlComments,
  T0,
  withCore,
} from "../support/index.ts";

const listParams = {
  now: T0,
  board_id: "LPF1",
  archived: 0,
  has_link: null,
  no_link: null,
  limit: 50,
  read_to: null,
};

describe("query plans", () => {
  test("TC-DATA-019 list queries seek columns by position and tickets by column, rank and ID", async () => {
    const plans = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const start = queryText(listTickets, listParams);
        const middle = queryText(listTickets, {
          ...listParams,
          read_to: JSON.stringify([["todo", "a", "LPF1-2"]]),
        });
        return {
          start: yield* explainPlan(start.sql, start.params),
          middle: yield* explainPlan(middle.sql, middle.params),
        };
      }),
    );
    for (const plan of [plans.start, plans.middle]) {
      expect(
        plan.some((l) => l.includes("USING INDEX columns_board_position")),
      ).toBe(true);
      expect(
        plan.some((l) =>
          l.includes(
            "USING INDEX tickets_board_column_rank (board_id=? AND column_id=? AND (rank,id)>(?,?))",
          ),
        ),
      ).toBe(true);
      expect(plan.some((l) => l.includes("USE TEMP B-TREE"))).toBe(false);
    }
  });

  test("TC-DATA-019 the archived list seeks tickets by number", async () => {
    const plan = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const { archived: _, read_to: __, ...filters } = listParams;
        const q = queryText(listArchivedTickets, { ...filters, after: 2 });
        return yield* explainPlan(q.sql, q.params);
      }),
    );
    expect(plan.join("\n")).toContain("(board_id=? AND number>?)");
    expect(plan.join("\n")).not.toContain("USE TEMP B-TREE");
  });

  test("TC-DATA-020 tag, incoming-link and history queries use their indexes", async () => {
    const plans = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* rawSql(
          "insert into tags (board_id, ticket_id, tag) values ('LPF1', 'LPF1-1', 'auth')",
        );
        yield* rawSql(
          "insert into links (from_id, type, to_id) values ('LPF1-1', 'blocks', 'LPF1-2')",
        );
        yield* rawSql(
          "insert into claim_log (ticket_id, action, holder, performed_by, at) values ('LPF1-1', 'claim', 'a', 'a', ?)",
          [T0],
        );
        const ex = (
          q: Parameters<typeof queryText>[0],
          p: Record<string, string>,
        ) => {
          const t = queryText(q, p);
          return explainPlan(t.sql, t.params);
        };
        return {
          // Tickets by tag on a board: a select on (board_id, tag), as the spec names it.
          tag: yield* explainPlan(
            "select ticket_id from tags where board_id = ? and tag = ?",
            ["LPF1", "auth"],
          ),
          link: yield* ex(listTicketLinks, { id: "LPF1-2" }),
          log: yield* ex(listClaimLog, { ticket_id: "LPF1-1" }),
        };
      }),
    );
    expect(plans.tag.join("\n")).toContain("tags_board_tag");
    expect(plans.link.join("\n")).toContain("links_to");
    expect(plans.log.join("\n")).toContain("claim_log_ticket");
  });

  test("TC-DATA-021 link filters use the links indexes and no body table", async () => {
    const specs = JSON.stringify([
      { type: "blocks", side: "from" },
      { type: "blocks", side: "to" },
    ]);
    const plan = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const q = queryText(listTickets, {
          ...listParams,
          has_link: specs,
          no_link: specs,
        });
        return { sql: q.sql, plan: yield* explainPlan(q.sql, q.params) };
      }),
    );
    expect(plan.sql).not.toContain("ticket_bodies");
    for (const line of plan.plan) {
      expect(line).not.toMatch(/SCAN l\b|SCAN links/);
      expect(line).not.toContain("ticket_bodies");
    }
  });

  test("TC-DATA-021 list queries never read ticket_bodies", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const qs = [queryText(listTickets, listParams)];
        const plans = [];
        for (const q of qs)
          plans.push(...(yield* explainPlan(q.sql, q.params)));
        return { texts: qs.map((q) => q.sql), plans };
      }),
    );
    for (const t of r.texts) expect(t).not.toContain("ticket_bodies");
    for (const p of r.plans) expect(p).not.toContain("ticket_bodies");
  });

  test("TC-REL-018 NFR3: lists never read descriptions", async () => {
    const run = (bodyBytes: number) =>
      withCore(
        Effect.gen(function* () {
          yield* seedF1();
          yield* seedMany(1000, { body: "x".repeat(bodyBytes) });
          const rec = recordStatements();
          const h = yield* Handle;
          expect(h.kb.file).toContain("kb.sqlite");
          const timed = Effect.gen(function* () {
            const t0 = performance.now();
            yield* effect(listTickets, { ...listParams, limit: 1000 });
            return performance.now() - t0;
          }).pipe(Effect.provide(rec.layer));
          yield* timed; // warm up
          const times = [];
          for (let i = 0; i < 5; i++) times.push(yield* timed);
          return { best: Math.min(...times), statements: [...rec.statements] };
        }),
      );
    const small = await run(1024);
    const large = await run(100 * 1024);
    for (const s of [...small.statements, ...large.statements])
      expect(stripSqlComments(s)).not.toContain("ticket_bodies");
    expect(large.statements.length).toBeGreaterThan(0);
    // Wall-clock ratios are noisy on shared CI runners, so the timing check only
    // runs as a perf test (KB_PERF_TESTS=1). The statement check above always runs.
    const ratio = large.best / Math.max(small.best, 0.05);
    if (process.env.KB_PERF_TESTS === "1") expect(ratio).toBeLessThan(2);
  }, 60_000);
});

// Layer is used by recordStatements consumers.
void Layer;
