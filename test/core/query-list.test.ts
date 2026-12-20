import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  explainPlan,
  rawSql,
  recordStatements,
  seedF1,
  seedF2,
  seedF3,
  seedMany,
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
    const pages: Page[] = [];
    let cursor: string | undefined;
    do {
      const page: Page = yield* Query.list({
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
        yield* seedF2();
        yield* Tickets.update("LPF1-1", { tags_add: ["ui"] });
        yield* claimAs("LPF1-2", "agent-a");
        yield* Tickets.archive("LPF1-3");
        const page = yield* Query.list({ board: "LPF1" });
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
        expect(ids(page)).not.toContain("LPF1-3");
      }),
    ));

  test("TC-QRY-002 filters, alone and combined", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* Tickets.update("LPF1-1", { tags_add: ["ui"] });
        yield* Tickets.update("LPF1-2", { tags_add: ["ui", "api"] });
        yield* Tickets.update("LPF1-3", { tags_add: ["api"] });
        yield* claimAs("LPF1-2", "agent-a");
        yield* claimAs("LPF1-4", "agent-a");
        yield* Tickets.archive("LPF1-3");
        const list = (f: Record<string, unknown>) =>
          Effect.map(Query.list({ board: "LPF1", ...f } as never), (p) =>
            nums(p as Page).sort(),
          );
        expect(yield* list({ column: "todo" })).toEqual([2]);
        expect(yield* list({ column: "backlog" })).toEqual([1]);
        expect(yield* list({ tags: ["ui"] })).toEqual([1, 2]);
        expect(yield* list({ claimed: true })).toEqual([2, 4]);
        expect(yield* list({ claimed: false })).toEqual([1]);
        expect(yield* list({ include_archived: true })).toEqual([1, 2, 3, 4]);
        // Combined = intersection.
        expect(yield* list({ tags: ["ui"], claimed: true })).toEqual([2]);
        expect(yield* list({ column: "todo", claimed: false })).toEqual([]);
        expect(yield* list({ tags: ["api"], include_archived: true })).toEqual([
          2, 3,
        ]);
      }),
    ));

  test("TC-QRY-003 unknown filter values", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        // Part-specified: tag = zz gives an empty list; column = nope is column_not_found (12).
        expect(ids(yield* Query.list({ board: "LPF1", tags: ["zz"] }))).toEqual(
          [],
        );
        yield* expectError(
          Query.list({ board: "LPF1", column: "nope" }),
          "column_not_found",
          12,
        );
      }),
    ));

  test("TC-QRY-004 one board and several boards", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const page = yield* Query.list({ board: "LPF1" });
        for (const id of ids(page)) expect(id.startsWith("LPF1-")).toBe(true);
        expect(ids(page)).toHaveLength(4);
        const err = yield* expectError(Query.list({}), "board_required", 3);
        expect(JSON.stringify(err)).toContain("OT1");
      }),
    ));

  test("TC-QRY-005 the default page is 50", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const all = yield* seedMany(120, { board: "LPF1" });
        const page = yield* Query.list({ board: "LPF1" });
        expect(page.tickets).toHaveLength(50);
        expect(ids(page)).toEqual(all.slice(0, 50));
        expect(page.next_cursor).toBeDefined();
      }),
    ));

  test("TC-QRY-006 following cursors returns every ticket once", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const all = yield* seedMany(120, {
          board: "LPF1",
          columns: ["backlog", "todo", "review"],
        });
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
          yield* seedF1();
          yield* seedMany(250, { board: "LPF1" });
          const one = yield* Query.list({ board: "LPF1", limit: 1 });
          expect(one.tickets).toHaveLength(1);
          expect(one.next_cursor).toBeDefined();
          const max = yield* Query.list({ board: "LPF1", limit: 200 });
          expect(max.tickets).toHaveLength(200);
          expect(max.next_cursor).toBeDefined();
        }),
      ));
    test.each([201, 0, -1])("TC-QRY-007 limit %i is invalid_input", (limit) =>
      withCore(
        Effect.gen(function* () {
          yield* seedF1();
          yield* seedMany(250, { board: "LPF1" });
          yield* expectError(
            Query.list({ board: "LPF1", limit }),
            "invalid_input",
            2,
          );
        }),
      ),
    );
  });

  test("TC-QRY-008 exactly one page of results", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* seedMany(50, { board: "LPF1" });
        const first = yield* Query.list({ board: "LPF1" });
        expect(first.tickets).toHaveLength(50);
        expect(first.next_cursor).toBeUndefined();
        yield* seedMany(1, { board: "LPF1" });
        const p1 = yield* Query.list({ board: "LPF1" });
        expect(p1.tickets).toHaveLength(50);
        expect(p1.next_cursor).toBeDefined();
        const p2 = yield* Query.list({ board: "LPF1", cursor: p1.next_cursor });
        expect(p2.tickets).toHaveLength(1);
        expect(p2.next_cursor).toBeUndefined();
      }),
    ));

  describe("TC-QRY-009 a cursor stays valid when tickets change between pages", () => {
    const changes: Array<
      [
        string,
        (
          lastOnPage1: string,
          first: string,
          notYetReturned: string,
        ) => Effect.Effect<unknown, unknown, never>,
        boolean?,
      ]
    > = [
      ["archive the cursor row", (last) => Tickets.archive(last)],
      ["purge the cursor row", (last) => Tickets.purge(last)],
      [
        "move the cursor row to another column",
        (last) => Tickets.move(last, { column: "review" }),
      ],
      [
        "move a ticket already returned to another column",
        (_l, first) => Tickets.move(first, { column: "review" }),
      ],
      [
        "move a ticket not yet returned to another column",
        (_l, _f, later) => Tickets.move(later, { column: "review" }),
        true,
      ],
      [
        "create a ticket",
        () =>
          Tickets.create({ board: "LPF1", title: "new", column: "backlog" }),
      ],
      [
        "update a title",
        (_l, first) => Tickets.update(first, { title: "renamed" }),
      ],
    ];
    test.each(changes)("TC-QRY-009 %s", (_name, change, movesLater = false) =>
      withCore(
        Effect.gen(function* () {
          yield* seedF1();
          const all = yield* seedMany(120, { board: "LPF1" });
          const page1 = yield* Query.list({ board: "LPF1" });
          const last = all[49] as string;
          const first = all[0] as string;
          const later = all[80] as string;
          yield* change(last, first, later);
          const page2 = yield* Query.list({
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
      yield* seedF3();
      yield* seedMany(120, { board: "LPF1", columns: ["todo"] });
      const todo = yield* Query.list({
        board: "LPF1",
        column: "todo",
        limit: 10,
      });
      const ot = yield* Query.list({ board: "OT1", limit: 1 });
      return { todo: todo.next_cursor as string, ot: ot.next_cursor };
    });
    test("TC-QRY-010 a malformed cursor", () =>
      withCore(
        Effect.gen(function* () {
          yield* setup;
          yield* expectError(
            Query.list({ board: "LPF1", cursor: "!!not-a-cursor" }),
            "invalid_input",
            2,
          );
        }),
      ));
    test("TC-QRY-010 a cursor with other filters", () =>
      withCore(
        Effect.gen(function* () {
          const { todo } = yield* setup;
          yield* expectError(
            Query.list({ board: "LPF1", column: "backlog", cursor: todo }),
            "invalid_input",
            2,
          );
        }),
      ));
    test("TC-QRY-010 a cursor from another board", () =>
      withCore(
        Effect.gen(function* () {
          const { todo } = yield* setup;
          yield* expectError(
            Query.list({ board: "OT1", cursor: todo }),
            "invalid_input",
            2,
          );
        }),
      ));
  });

  test("TC-QRY-011 paging uses a keyset, with no OFFSET", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* seedMany(1000, { board: "LPF1" });
        const rec = yield* recordStatements();
        const runPage = (cursor?: string) =>
          Effect.gen(function* () {
            const t0 = performance.now();
            const page: Page = yield* Query.list({
              board: "LPF1",
              limit: 50,
              cursor,
            });
            return { page, ms: performance.now() - t0 };
          });
        const first = yield* runPage();
        const firstStmt = rec
          .statements()
          .filter((s) => /FROM\s+tickets/i.test(s.sql))
          .at(-1);
        expect(firstStmt).toBeDefined();
        expect(firstStmt?.sql).not.toMatch(/OFFSET/i);
        // Walk to a deep page (page 19 of 20).
        let cursor = first.page.next_cursor;
        for (let i = 0; i < 17; i++)
          cursor = (yield* runPage(cursor)).page.next_cursor;
        const deepRun = yield* runPage(cursor);
        const deepStmt = rec
          .statements()
          .filter((s) => /FROM\s+tickets/i.test(s.sql))
          .at(-1);
        expect(deepStmt?.sql).not.toMatch(/OFFSET/i);
        for (const s of [firstStmt, deepStmt]) {
          const plan = (yield* explainPlan(s?.sql ?? "", s?.params)).join("\n");
          expect(plan).toContain("tickets_board_column_rank");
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
        yield* seedF1();
        const all = yield* seedMany(100, { board: "LPF1", columns: ["todo"] });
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
        yield* seedF2();
        yield* Tickets.update("LPF1-1", { tags_add: ["a"] });
        yield* Tickets.update("LPF1-2", { tags_add: ["b"] });
        yield* Tickets.update("LPF1-3", { tags_add: ["a", "b"] });
        const list = (tags: string[]) =>
          Effect.map(Query.list({ board: "LPF1", tags }), (p) =>
            nums(p).sort(),
          );
        // OQ-13: any of the tags; an empty list is no filter.
        expect(yield* list(["a"])).toEqual([1, 3]);
        expect(yield* list(["a", "b"])).toEqual([1, 2, 3]);
        expect(yield* list([])).toEqual([1, 2, 3, 4]);
        // nextTicket side (OQ-12) is covered in next-ticket.test.ts; check it here too.
        expect(
          (yield* Query.nextTicket({ board: "LPF1", tags: ["b"] }))?.id,
        ).toBe("LPF1-2");
        expect((yield* Query.nextTicket({ board: "LPF1", tags: [] }))?.id).toBe(
          "LPF1-1",
        );
      }),
    ));
});
