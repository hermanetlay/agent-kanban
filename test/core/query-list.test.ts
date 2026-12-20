import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  explainPlan,
  queryText,
  rawSql,
  recordStatements,
  seedF1,
  seedF2,
  seedF3,
  seedMany,
  stripSqlComments,
  T0,
  withCore,
} from "../support/index.ts";

type Page = {
  tickets: ReadonlyArray<{ id: string }>;
  next_cursor?: string | undefined;
};
const ids = (p: Page) => p.tickets.map((t) => t.id);
const nums = (p: Page) => p.tickets.map((t) => Number(t.id.split("-")[1]));

const allPages = (filters: Record<string, unknown>, limit?: number) =>
  Effect.gen(function* () {
    const query = yield* Query;
    const pages: Page[] = [];
    let cursor: string | undefined;
    do {
      const page: Page = yield* query.list({
        ...filters,
        limit,
        cursor,
      } as never);
      pages.push(page);
      cursor = page.next_cursor;
    } while (cursor);
    return pages;
  });

describe("list_tickets", () => {
  test("TC-QRY-001 default list: summaries, board order, no archived", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        const tickets = yield* Tickets;
        yield* seedF2();
        yield* tickets.update({ id: "LPF1-1", tags_add: ["ui"] });
        yield* claimAs("LPF1-2", "agent-a");
        yield* tickets.archive({ id: "LPF1-3" });
        const page = yield* query.list({ board: "LPF1" });
        expect(nums(page)).toEqual([1, 2, 4]);
        for (const t of page.tickets) {
          expect(t).toHaveProperty("id");
          expect(t).toHaveProperty("title");
          expect(t).toHaveProperty("column");
          expect(t).toHaveProperty("rank");
          expect(t).toHaveProperty("tags");
          expect(t).toHaveProperty("rev");
          expect(t).not.toHaveProperty("body");
          expect(t).not.toHaveProperty("description");
        }
        const t2 = page.tickets.find((t) => t.id === "LPF1-2");
        expect(t2?.holder).toBe("agent-a");
        expect(t2?.stale).toBe(false);
        expect(ids(page)).not.toContain("LPF1-3");
      }),
    ));

  test("TC-QRY-002 filters, alone and combined", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        const tickets = yield* Tickets;
        yield* seedF2();
        yield* tickets.update({ id: "LPF1-1", tags_add: ["ui"] });
        yield* tickets.update({ id: "LPF1-2", tags_add: ["ui", "api"] });
        yield* tickets.update({ id: "LPF1-3", tags_add: ["api"] });
        yield* claimAs("LPF1-2", "agent-a");
        yield* claimAs("LPF1-4", "agent-a");
        yield* tickets.archive({ id: "LPF1-3" });
        const list = (f: Record<string, unknown>) =>
          Effect.map(query.list({ board: "LPF1", ...f } as never), (p) =>
            nums(p as Page).sort(),
          );
        expect(yield* list({ column: "todo" })).toEqual([2]);
        expect(yield* list({ column: "backlog" })).toEqual([1]);
        expect(yield* list({ tags: ["ui"] })).toEqual([1, 2]);
        expect(yield* list({ claimed: true })).toEqual([2, 4]);
        expect(yield* list({ claimed: false })).toEqual([1]);
        expect(yield* list({ archived: true })).toEqual([3]);
        expect(yield* list({ archived: false })).toEqual([1, 2, 4]);
        // Combined = intersection.
        expect(yield* list({ tags: ["ui"], claimed: true })).toEqual([2]);
        expect(yield* list({ column: "todo", claimed: false })).toEqual([]);
        expect(yield* list({ column: "backlog", tags: ["ui"] })).toEqual([1]);
        expect(yield* list({ tags: ["api"], archived: true })).toEqual([3]);

        // Stale filter (OQ-34): a claim in any column is included, the Done
        // column too; archived tickets are only listed with archived: true (OQ-55).
        yield* tickets.move({ id: "LPF1-4", column: "done" }); // moves to done, auto-releases claim
        yield* claimAs("LPF1-4", "agent-a"); // reclaim inside done: the claim survives
        yield* claimAs("LPF1-1", "agent-a"); // claim then archive below
        yield* tickets.archive({ id: "LPF1-1" }); // claimed archived ticket
        yield* TestClock.adjust("40 minutes");
        // Fresh claim after the 40-minute jump: must appear in claimed but NOT stale.
        const fresh = (yield* tickets.create({
          board: "LPF1",
          title: "Fresh",
          column: "backlog",
        })) as { id: string };
        yield* claimAs(fresh.id, "agent-b");
        expect(yield* list({ stale: true })).toEqual([2, 4]);
        expect(yield* list({ stale: true, archived: true })).toEqual([1]);
        // Discriminates stale from claimed: fresh claim is claimed but not stale.
        expect(yield* list({ claimed: true })).toEqual([2, 4, 5]);
      }),
    ));

  test("TC-QRY-029 archive sets rank -1 and archived-only lists never mix", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        const tickets = yield* Tickets;
        yield* seedF2();
        const before = yield* tickets.get({ id: "LPF1-2" });
        yield* tickets.archive({ id: "LPF1-2" });
        const archived = yield* tickets.get({ id: "LPF1-2" });
        expect(archived.rank).toBe("-1");
        expect(archived.archived).toBe(true);
        expect(archived.rev).toBe(before.rev);
        // Normal list: active tickets only.
        expect(ids(yield* query.list({ board: "LPF1" }))).toEqual([
          "LPF1-1",
          "LPF1-3",
          "LPF1-4",
        ]);
        // Archived-only list: no active tickets mixed in.
        expect(
          ids(yield* query.list({ board: "LPF1", archived: true })),
        ).toEqual(["LPF1-2"]);
        yield* tickets.archive({ id: "LPF1-4" });
        expect(
          ids(yield* query.list({ board: "LPF1", archived: true })),
        ).toEqual(["LPF1-2", "LPF1-4"]);
        expect(
          ids(yield* query.list({ board: "LPF1", archived: false })),
        ).toEqual(["LPF1-1", "LPF1-3"]);
        expect(ids(yield* query.list({ board: "LPF1" }))).toEqual([
          "LPF1-1",
          "LPF1-3",
        ]);
        // A cursor issued for an archived-only list is rejected on an active list.
        const archivedPage = yield* query.list({
          board: "LPF1",
          archived: true,
          limit: 1,
        });
        expect(archivedPage.next_cursor).toBeDefined();
        yield* expectError(
          query.list({
            board: "LPF1",
            archived: false,
            cursor: archivedPage.next_cursor as string,
          }),
          "invalid_input",
          { exit: 2 },
        );
      }),
    ));

  test("TC-QRY-003 unknown filter values", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        yield* seedF2();
        // Part-specified: tag = zz gives an empty list; column = nope is column_not_found (12).
        expect(ids(yield* query.list({ board: "LPF1", tags: ["zz"] }))).toEqual(
          [],
        );
        yield* expectError(
          query.list({ board: "LPF1", column: "nope" }),
          "column_not_found",
          { exit: 12 },
        );
      }),
    ));

  test("TC-QRY-004 one board and several boards", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        yield* seedF3();
        const page = yield* query.list({ board: "LPF1" });
        for (const id of ids(page)) expect(id.startsWith("LPF1-")).toBe(true);
        expect(ids(page)).toHaveLength(4);
        const err = yield* expectError(query.list({}), "board_required", {
          exit: 3,
        });
        expect(JSON.stringify(err)).toContain("OT1");
      }),
    ));

  test("TC-QRY-005 the default page is 50", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        const _tickets = yield* Tickets;
        yield* seedF1();
        const all = yield* seedMany("LPF1", 120);
        const page = yield* query.list({ board: "LPF1" });
        expect(page.tickets).toHaveLength(50);
        expect(ids(page)).toEqual(all.slice(0, 50));
        expect(page.next_cursor).toBeDefined();
      }),
    ));

  test("TC-QRY-006 following cursors returns every ticket once", () =>
    withCore(
      Effect.gen(function* () {
        const _query = yield* Query;
        const _tickets = yield* Tickets;
        yield* seedF1();
        const all = yield* seedMany("LPF1", 120, {
          columns: ["backlog", "todo", "review"],
        });
        const counts = Object.fromEntries(
          (yield* rawSql<{ column_id: string; n: number }>(
            "SELECT column_id, COUNT(*) AS n FROM tickets WHERE board_id = 'LPF1' GROUP BY column_id",
          )).map((r) => [r.column_id, r.n]),
        );
        expect(counts).toEqual({ backlog: 40, todo: 40, review: 40 });
        const pages = yield* allPages({ board: "LPF1" });
        expect(pages.map((p) => p.tickets.length)).toEqual([50, 50, 20]);
        const got = pages.flatMap(ids);
        expect(got).toEqual(all);
        expect(new Set(got).size).toBe(120);
        expect(pages.at(-1)?.next_cursor).toBeUndefined();
      }),
    ));

  describe("TC-QRY-007 limits: 1, 200, 201, 0, negative", () => {
    test("TC-QRY-007 limits 1 and 200", () =>
      withCore(
        Effect.gen(function* () {
          const query = yield* Query;
          const _tickets = yield* Tickets;
          yield* seedF1();
          yield* seedMany("LPF1", 250);
          const one = yield* query.list({ board: "LPF1", limit: 1 });
          expect(one.tickets).toHaveLength(1);
          expect(one.next_cursor).toBeDefined();
          const max = yield* query.list({ board: "LPF1", limit: 200 });
          expect(max.tickets).toHaveLength(200);
          expect(max.next_cursor).toBeDefined();
        }),
      ));
    test.each([201, 0, -1])("TC-QRY-007 limit %i is invalid_input", (limit) =>
      withCore(
        Effect.gen(function* () {
          const query = yield* Query;
          yield* seedF1();
          yield* seedMany("LPF1", 250);
          yield* expectError(
            query.list({ board: "LPF1", limit }),
            "invalid_input",
            { exit: 2 },
          );
        }),
      ),
    );
  });

  test("TC-QRY-008 exactly one page of results", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        const _tickets = yield* Tickets;
        yield* seedF1();
        yield* seedMany("LPF1", 50);
        const first = yield* query.list({ board: "LPF1" });
        expect(first.tickets).toHaveLength(50);
        expect(first.next_cursor).toBeUndefined();
        yield* seedMany("LPF1", 1);
        const p1 = yield* query.list({ board: "LPF1" });
        expect(p1.tickets).toHaveLength(50);
        expect(p1.next_cursor).toBeDefined();
        const p2 = yield* query.list({ board: "LPF1", cursor: p1.next_cursor });
        expect(p2.tickets).toHaveLength(1);
        expect(p2.next_cursor).toBeUndefined();
      }),
    ));

  describe("TC-QRY-009 a cursor stays valid when tickets change between pages", () => {
    // biome-ignore lint/suspicious/noExplicitAny: service type resolved when src exists
    type Tix = any;
    const changes: Array<
      [
        string,
        (
          tickets: Tix,
          lastOnPage1: string,
          first: string,
          notYetReturned: string,
        ) => Effect.Effect<unknown, unknown, never>,
        boolean?,
      ]
    > = [
      [
        "archive the cursor row",
        (tickets, last) => tickets.archive({ id: last }),
      ],
      ["purge the cursor row", (tickets, last) => tickets.purge({ id: last })],
      [
        "move the cursor row to another column",
        (tickets, last) => tickets.move({ id: last, column: "review" }),
      ],
      [
        "move a ticket already returned to another column",
        (tickets, _l, first) => tickets.move({ id: first, column: "review" }),
      ],
      [
        "move a ticket not yet returned to another column",
        (tickets, _l, _f, later) =>
          tickets.move({ id: later, column: "review" }),
        true,
      ],
      [
        "create a ticket",
        (tickets) =>
          tickets.create({ board: "LPF1", title: "new", column: "backlog" }),
      ],
      [
        "update a title",
        (tickets, _l, first) => tickets.update({ id: first, title: "renamed" }),
      ],
    ];
    test.each(changes)("TC-QRY-009 %s", (_name, change, movesLater = false) =>
      withCore(
        Effect.gen(function* () {
          const query = yield* Query;
          const tickets = yield* Tickets;
          yield* seedF1();
          const all = yield* seedMany("LPF1", 120);
          const page1 = yield* query.list({ board: "LPF1" });
          const last = all[49] as string;
          const first = all[0] as string;
          const later = all[80] as string;
          yield* change(tickets, last, first, later);
          const page2 = yield* query.list({
            board: "LPF1",
            cursor: page1.next_cursor,
          });
          const touched = new Set(
            movesLater ? [last, first, later] : [last, first],
          );
          const seen = [...ids(page1), ...ids(page2)].filter(
            (i) => !touched.has(i),
          );
          expect(new Set(seen).size).toBe(seen.length);
          for (const id of all.slice(0, 100))
            if (!touched.has(id)) expect(seen).toContain(id);
        }),
      ),
    );
  });

  describe("TC-QRY-010 a bad cursor, or a cursor with other filters", () => {
    // errors.md section 2: invalid_input (exit 2).
    const setup = Effect.gen(function* () {
      const query = yield* Query;
      yield* seedF3();
      yield* seedMany("LPF1", 120, { columns: ["todo"] });
      const todo = yield* query.list({
        board: "LPF1",
        column: "todo",
        limit: 10,
      });
      const ot = yield* query.list({ board: "OT1", limit: 1 });
      return { todo: todo.next_cursor as string, ot: ot.next_cursor };
    });
    test("TC-QRY-010 a malformed cursor", () =>
      withCore(
        Effect.gen(function* () {
          const query = yield* Query;
          yield* setup;
          yield* expectError(
            query.list({ board: "LPF1", cursor: "!!not-a-cursor" }),
            "invalid_input",
            { exit: 2 },
          );
        }),
      ));
    test("TC-QRY-010 a cursor with other filters", () =>
      withCore(
        Effect.gen(function* () {
          const query = yield* Query;
          const { todo } = yield* setup;
          yield* expectError(
            query.list({ board: "LPF1", column: "backlog", cursor: todo }),
            "invalid_input",
            { exit: 2 },
          );
        }),
      ));
    test("TC-QRY-010 a cursor from another board", () =>
      withCore(
        Effect.gen(function* () {
          const query = yield* Query;
          const { todo } = yield* setup;
          yield* expectError(
            query.list({ board: "OT1", cursor: todo }),
            "invalid_input",
            { exit: 2 },
          );
        }),
      ));
  });

  test("TC-QRY-011 paging uses a keyset, with no OFFSET", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        yield* seedF1();
        yield* seedMany("LPF1", 1000);
        const rec = recordStatements();
        const runPage = (cursor?: string) =>
          Effect.gen(function* () {
            const t0 = performance.now();
            const page: Page = yield* query.list({
              board: "LPF1",
              limit: 50,
              cursor,
            });
            return { page, ms: performance.now() - t0 };
          }).pipe(Effect.provide(rec.layer));
        const first = yield* runPage();
        const firstStmts: string[] = [...rec.statements];
        expect(firstStmts.length).toBeGreaterThan(0);
        expect(firstStmts.some((s) => /FROM\s+tickets/i.test(s))).toBe(true);
        for (const s of firstStmts)
          expect(stripSqlComments(s)).not.toMatch(/OFFSET/i);
        // Walk to a deep page (page 19 of 20).
        let cursor = first.page.next_cursor;
        for (let i = 0; i < 17; i++)
          cursor = (yield* runPage(cursor)).page.next_cursor;
        const deepRun = yield* runPage(cursor);
        const deepStmts: string[] = [...rec.statements];
        expect(deepStmts.length).toBeGreaterThan(firstStmts.length);
        for (const s of deepStmts)
          expect(stripSqlComments(s)).not.toMatch(/OFFSET/i);
        // Explain the SQL from the query file: page 1 uses the start cursor
        // below every row, and a deep page uses a later cursor. Both share one
        // keyset shape (RFC-0003 §4).
        const listSql = readFileSync(
          new URL(
            "../../src/queries/tickets/list_tickets.sql",
            import.meta.url,
          ),
          "utf8",
        );
        expect(stripSqlComments(listSql)).not.toMatch(/OFFSET/i);
        const baseParams = {
          now: T0,
          board_id: "LPF1",
          archived: 0,
          limit: 50,
          cursor_position: -1,
          cursor_rank: "",
          cursor_id: "",
        };
        const queries = [
          queryText({ sql: listSql }, baseParams),
          queryText(
            { sql: listSql },
            {
              ...baseParams,
              cursor_position: 1,
              cursor_rank: "m0000p0",
              cursor_id: "LPF1-900",
            },
          ),
        ];
        for (const q of queries) {
          const plan = (yield* explainPlan(q.sql, q.params)).join("\n");
          expect(plan).toContain("USING INDEX columns_board_position");
          expect(plan).toContain("USING INDEX tickets_board_column_rank");
          expect(plan).not.toContain("USE TEMP B-TREE");
          // RFC-0003 §4: first page uses a start cursor below every row, so the
          // query has one shape (keyset, no OFFSET).
          expect(plan).toContain(
            "USING INDEX tickets_board_column_rank (board_id=? AND column_id=? AND (rank,id)>(?,?))",
          );
        }
        // Median of 5 runs each; deep page under 5x the first page.
        const median = (xs: number[]) =>
          [...xs].sort((a, b) => a - b)[2] as number;
        const firstTimes: number[] = [];
        const deepTimes: number[] = [];
        for (let i = 0; i < 5; i++) {
          firstTimes.push((yield* runPage()).ms);
          deepTimes.push((yield* runPage(cursor)).ms);
        }
        expect(deepRun.page.tickets.length).toBeGreaterThan(0);
        expect(median(deepTimes)).toBeLessThan(
          5 * Math.max(median(firstTimes), 1),
        );
      }),
      60_000,
    ));

  test("TC-QRY-012 tied ranks do not lose tickets at a page edge", () =>
    withCore(
      Effect.gen(function* () {
        const _query = yield* Query;
        yield* seedF1();
        const all = yield* seedMany("LPF1", 100, { columns: ["todo"] });
        const a = all[49] as string;
        const b = all[50] as string;
        const [rank] = yield* rawSql("SELECT rank FROM tickets WHERE id = ?", [
          a,
        ]);
        yield* rawSql("UPDATE tickets SET rank = ? WHERE id = ?", [
          rank?.rank,
          b,
        ]);
        const pages = yield* allPages({ board: "LPF1" }, 50);
        const got = pages.flatMap(ids);
        expect(got.filter((i) => i === a)).toHaveLength(1);
        expect(got.filter((i) => i === b)).toHaveLength(1);
        expect(new Set(got).size).toBe(100);
        // Ties are ordered by ID.
        expect(got.indexOf(a)).toBeLessThan(got.indexOf(b));
      }),
    ));

  test("TC-QRY-028 the tags filter", () =>
    withCore(
      Effect.gen(function* () {
        const query = yield* Query;
        const tickets = yield* Tickets;
        yield* seedF2();
        yield* tickets.update({ id: "LPF1-1", tags_add: ["a"] });
        yield* tickets.update({ id: "LPF1-2", tags_add: ["b"] });
        yield* tickets.update({ id: "LPF1-3", tags_add: ["a", "b"] });
        const list = (tags: string[]) =>
          Effect.map(query.list({ board: "LPF1", tags }), (p) =>
            nums(p).sort(),
          );
        // OQ-13: any of the tags; an empty list is no filter.
        expect(yield* list(["a"])).toEqual([1, 3]);
        expect(yield* list(["a", "b"])).toEqual([1, 2, 3]);
        expect(yield* list([])).toEqual([1, 2, 3, 4]);
        // nextTicket side (OQ-12) is covered in next-ticket.test.ts; check it here too.
        expect(
          (yield* query.nextTicket({
            board: "LPF1",
            column: "todo",
            tags: ["b"],
          }))?.id,
        ).toBe("LPF1-2");
        expect(
          (yield* query.nextTicket({
            board: "LPF1",
            column: "backlog",
            tags: [],
          }))?.id,
        ).toBe("LPF1-1");
      }),
    ));
});
