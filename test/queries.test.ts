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
  moveTicket,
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
    ...over,
  });

describe("next_ticket", () => {
  test("skips claimed, archived, done and blocked tickets, in board order", async () => {
    const result = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const claimed = yield* addTicket("LPF1", "claimed", { rank: "a" });
        const archived = yield* addTicket("LPF1", "archived", { rank: "b" });
        const done = yield* addTicket("LPF1", "done", {
          column: "done",
          rank: "a",
        });
        const blocked = yield* addTicket("LPF1", "blocked", { rank: "c" });
        const blocker = yield* addTicket("LPF1", "blocker", {
          column: "backlog",
          rank: "z",
        });
        const free = yield* addTicket("LPF1", "free", { rank: "d" });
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
        const first = yield* effect(nextTicket, {
          board_id: "LPF1",
          tags: null,
        });
        // the blocker sits in backlog (position 0), so it comes first and is itself free
        yield* effect(claimTicket, {
          ticket_id: blocker,
          holder: "h",
          now: NOW,
        });
        const second = yield* effect(nextTicket, {
          board_id: "LPF1",
          tags: null,
        });
        // finish the blocker: moving it to done unblocks the dependent
        yield* effect(moveTicket, {
          id: blocker,
          column_id: "done",
          rank: "b",
          now: NOW,
        });
        const third = yield* effect(nextTicket, {
          board_id: "LPF1",
          tags: null,
        });
        return {
          first: first?.id,
          second: second?.id,
          third: third?.id,
          blocked,
          free,
          blocker,
          done,
        };
      }),
    );
    expect(result.first).toBe(result.blocker);
    expect(result.second).not.toBe(result.blocked);
    expect(result.second).toBe(result.free);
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
          tags: JSON.stringify(["backend", "x"]),
        });
        const none = yield* effect(nextTicket, {
          board_id: "LPF1",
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

  test("filters by column, tag, claim state, staleness and link, and hides archived", async () => {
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
          tag: ids(yield* page({ tag: "ui" })),
          claimed: ids(yield* page({ claimed: 1 })),
          unclaimed: ids(yield* page({ claimed: 0 })),
          stale: ids(yield* page({ stale: 1 })),
          fresh: ids(yield* page({ claimed: 1, stale: 0 })),
          linked: ids(yield* page({ linked_to: c, include_archived: 1 })),
          summary: (yield* page()).find((x) => x.id === a),
        };
      }),
    );
    expect(r.column).toEqual([r.b]);
    expect(r.hidden).toEqual([]);
    expect(r.tag).toEqual([r.a]);
    expect(r.claimed).toEqual([r.a, r.c]);
    expect(r.unclaimed).toEqual([]);
    expect(r.stale).toEqual([r.a]); // claimed two hours ago, threshold 30 minutes
    expect(r.fresh).toEqual([r.c]);
    expect(r.linked).toEqual([r.b]);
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
  test("a new board gets three rows, one per pair", async () => {
    const rows = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        return yield* effect(listReltypes, { board_id: "LPF1" });
      }),
    );
    expect(rows.map((r) => [r.id, r.inverse, r.blocking])).toEqual([
      ["depends-on", "blocks", 1],
      ["duplicates", "duplicated-by", 0],
      ["relates-to", "relates-to", 0],
    ]);
  });
});
