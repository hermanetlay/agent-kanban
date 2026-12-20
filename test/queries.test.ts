import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { effect } from "reylo/effect";
import {
  addLink,
  addTag,
  blockingPath,
  claimedTicketsWithTags,
  claimTicket,
  deleteTags,
  listBoardTags,
  listReltypes,
  listTickets,
  mergeTags,
  nextTicket,
  setTicketArchived,
} from "../src/queries/generated.ts";
import { addTicket, NOW, seedBoard, withStore } from "./support/store.ts";

const page = (over: Partial<Parameters<typeof listTickets.run>[1]> = {}) =>
  effect(listTickets, {
    board_id: "LPF1",
    now: NOW,
    include_archived: 0,
    limit: 50,
    // The start cursor sits below every row (RFC-0003 section 4, Query).
    cursor_position: -1,
    cursor_rank: "",
    cursor_id: "",
    ...over,
  });

describe("next_ticket", () => {
  test("returns the top free ticket of one column, skipping claimed, archived and blocked ones", async () => {
    const result = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const claimed = yield* addTicket("LPF1", "claimed", { rank: "a" });
        const archived = yield* addTicket("LPF1", "archived", { rank: "b" });
        const blocked = yield* addTicket("LPF1", "blocked", { rank: "c" });
        const free = yield* addTicket("LPF1", "free", { rank: "d" });
        const blocker = yield* addTicket("LPF1", "blocker", {
          column: "backlog",
          rank: "z",
        });
        const elsewhere = yield* addTicket("LPF1", "elsewhere", {
          column: "in-progress",
          rank: "0",
        });
        yield* effect(claimTicket, {
          ticket_id: claimed,
          holder: "h",
          now: NOW,
        });
        yield* effect(setTicketArchived, {
          id: archived,
          archived: 1,
          now: NOW,
        });
        yield* effect(addLink, {
          from_id: blocked,
          type: "depends-on",
          to_id: blocker,
        });
        const next = (column_id: string) =>
          effect(nextTicket, { board_id: "LPF1", column_id, tags: null });
        // Only the named column counts: `elsewhere` ranks first on the board but is not in todo.
        const first = yield* next("todo");
        const backlog = yield* next("backlog");
        yield* effect(claimTicket, { ticket_id: free, holder: "h", now: NOW });
        // `blocked` still depends on an unarchived blocker, so todo has nothing left.
        const second = yield* next("todo");
        // A blocker stops blocking once it is archived, whatever column it is in.
        yield* effect(setTicketArchived, {
          id: blocker,
          archived: 1,
          now: NOW,
        });
        const third = yield* next("todo");
        return {
          first: first?.id,
          backlog: backlog?.id,
          second,
          third: third?.id,
          blocked,
          free,
          blocker,
          elsewhere,
        };
      }),
    );
    expect(result.first).toBe(result.free);
    expect(result.backlog).toBe(result.blocker);
    expect(result.second).toBeNull();
    expect(result.third).toBe(result.blocked);
  });

  test("honours tags and returns nothing when nothing matches", async () => {
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const a = yield* addTicket("LPF1", "a", { rank: "a" });
        const b = yield* addTicket("LPF1", "b", { rank: "b" });
        yield* effect(addTag, {
          board_id: "LPF1",
          ticket_id: b,
          tag: "backend",
        });
        const withTag = yield* effect(nextTicket, {
          board_id: "LPF1",
          column_id: "todo",
          tags: JSON.stringify(["backend", "x"]),
        });
        const none = yield* effect(nextTicket, {
          board_id: "LPF1",
          column_id: "todo",
          tags: JSON.stringify(["nope"]),
        });
        return { a, b, withTag: withTag?.id, none };
      }),
    );
    expect(r.withTag).toBe(r.b);
    expect(r.none).toBeNull();
  });
});

describe("list_tickets", () => {
  test("pages by keyset in board order with no overlap", async () => {
    const ids = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        for (let i = 0; i < 5; i++)
          yield* addTicket("LPF1", `t${i}`, {
            column: i < 3 ? "todo" : "review",
            rank: `r${i}`,
          });
        const seen: string[] = [];
        let cursor:
          | { cursor_id: string; cursor_position: number; cursor_rank: string }
          | undefined;
        for (;;) {
          const rows = yield* page({ limit: 2, ...cursor });
          for (const r of rows) seen.push(r.id);
          const last = rows.at(-1);
          if (rows.length < 2 || !last) break;
          cursor = {
            cursor_id: last.id,
            cursor_position: last.column_position,
            cursor_rank: last.rank,
          };
        }
        return seen;
      }),
    );
    expect(ids).toEqual(["LPF1-1", "LPF1-2", "LPF1-3", "LPF1-4", "LPF1-5"]);
  });

  test("filters by column, tags, claim state and staleness, and hides archived", async () => {
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const a = yield* addTicket("LPF1", "a");
        const b = yield* addTicket("LPF1", "b", { column: "review" });
        const c = yield* addTicket("LPF1", "c");
        yield* effect(addTag, { board_id: "LPF1", ticket_id: a, tag: "ui" });
        yield* effect(claimTicket, {
          ticket_id: a,
          holder: "old",
          now: "2026-12-18T08:00:00Z",
        });
        yield* effect(claimTicket, {
          ticket_id: c,
          holder: "new",
          now: "2026-12-18T09:50:00Z",
        });
        yield* effect(addLink, { from_id: b, type: "relates-to", to_id: c });
        yield* effect(setTicketArchived, { id: b, archived: 1, now: NOW });
        const ids = (rows: readonly { id: string }[]) => rows.map((x) => x.id);
        return {
          a,
          b,
          c,
          column: ids(
            yield* page({ column_id: "review", include_archived: 1 }),
          ),
          hidden: ids(yield* page({ column_id: "review" })),
          tag: ids(yield* page({ tags: '["ui"]' })),
          tags: ids(yield* page({ tags: '["ui","zz"]' })),
          claimed: ids(yield* page({ claimed: 1 })),
          unclaimed: ids(yield* page({ claimed: 0 })),
          stale: ids(yield* page({ stale: 1 })),
          fresh: ids(yield* page({ claimed: 1, stale: 0 })),
          summary: (yield* page()).find((x) => x.id === a),
        };
      }),
    );
    expect(r.column).toEqual([r.b]);
    expect(r.hidden).toEqual([]);
    expect(r.tag).toEqual([r.a]);
    expect(r.tags).toEqual([r.a]);
    expect(r.claimed).toEqual([r.a, r.c]);
    expect(r.unclaimed).toEqual([]);
    expect(r.stale).toEqual([r.a]); // claimed two hours ago, threshold 30 minutes
    expect(r.fresh).toEqual([r.c]);
    expect(r.summary).toMatchObject({
      tags: ["ui"],
      claim_holder: "old",
      stale: 1,
    });
  });
});

describe("links", () => {
  test("blocking_path finds the path that would close a cycle, and nothing for a safe link", async () => {
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const a = yield* addTicket("LPF1", "a");
        const b = yield* addTicket("LPF1", "b");
        const c = yield* addTicket("LPF1", "c");
        yield* effect(addLink, { from_id: a, type: "depends-on", to_id: b });
        yield* effect(addLink, { from_id: b, type: "depends-on", to_id: c });
        // adding c -> a would close a cycle: a already reaches c
        const cycle = yield* effect(blockingPath, {
          board_id: "LPF1",
          start: a,
          target: c,
        });
        // adding a -> c is fine: c reaches nothing
        const safe = yield* effect(blockingPath, {
          board_id: "LPF1",
          start: c,
          target: a,
        });
        // relates-to is not blocking
        yield* effect(addLink, { from_id: c, type: "relates-to", to_id: a });
        const nonBlocking = yield* effect(blockingPath, {
          board_id: "LPF1",
          start: c,
          target: a,
        });
        return { cycle: cycle?.path, safe, nonBlocking, a, b, c };
      }),
    );
    expect(r.cycle).toBe(`,${r.a},${r.b},${r.c},`);
    expect(r.safe).toBeNull();
    expect(r.nonBlocking).toBeNull();
  });
});

describe("tags", () => {
  test("merge adds the target tag, finds claimed tickets, and deletes the old tags", async () => {
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const a = yield* addTicket("LPF1", "a");
        const b = yield* addTicket("LPF1", "b");
        yield* effect(addTag, { board_id: "LPF1", ticket_id: a, tag: "ui" });
        yield* effect(addTag, {
          board_id: "LPF1",
          ticket_id: b,
          tag: "frontend",
        });
        yield* effect(claimTicket, { ticket_id: b, holder: "h", now: NOW });
        const tags = JSON.stringify(["ui", "frontend"]);
        const blocking = yield* effect(claimedTicketsWithTags, {
          board_id: "LPF1",
          tags,
        });
        yield* effect(mergeTags, { board_id: "LPF1", tags, into: "web" });
        yield* effect(deleteTags, { board_id: "LPF1", tags, into: "web" });
        const after = yield* effect(listBoardTags, { board_id: "LPF1" });
        return { blocking, after, b };
      }),
    );
    expect(r.blocking).toEqual([{ ticket_id: r.b, holder: "h" }]);
    expect(r.after).toEqual([{ tag: "web", tickets: 2 }]);
  });
});

describe("default relationship types", () => {
  test("a new board gets two rows, one per pair", async () => {
    const rows = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        return yield* effect(listReltypes, { board_id: "LPF1" });
      }),
    );
    expect(rows.map((r) => [r.id, r.inverse, r.blocking])).toEqual([
      ["depends-on", "blocks", 1],
      ["relates-to", "relates-to", 0],
    ]);
  });
});
