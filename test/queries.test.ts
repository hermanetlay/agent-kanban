import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { effect } from "reylo/effect";
import {
  addLink,
  addTag,
  claimedTicketsWithTag,
  claimTicket,
  deleteTag,
  listBoardTags,
  listReltypes,
  listTickets,
  setTicketArchived,
} from "../src/queries/generated.ts";
import { addTicket, NOW, seedBoard, withStore } from "./support/store.ts";

const page = (over: Partial<Parameters<typeof listTickets.run>[1]> = {}) =>
  effect(listTickets, {
    board_id: "LPF1",
    now: NOW,
    archived: 0,
    limit: 50,
    // The start cursor sits below every row (RFC-0003 section 4, Query).
    cursor_position: -1,
    cursor_rank: "",
    cursor_id: "",
    ...over,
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
        yield* effect(addLink, { from_id: b, type: "blocks", to_id: c });
        yield* effect(setTicketArchived, { id: b, archived: 1, now: NOW });
        const ids = (rows: readonly { id: string }[]) => rows.map((x) => x.id);
        return {
          a,
          b,
          c,
          column: ids(yield* page({ column_id: "review", archived: 1 })),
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

describe("tags", () => {
  test("delete removes a tag on a board and finds claimed tickets carrying it", async () => {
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
        const blocking = yield* effect(claimedTicketsWithTag, {
          board_id: "LPF1",
          tag: "ui",
        });
        const claimedB = yield* effect(claimedTicketsWithTag, {
          board_id: "LPF1",
          tag: "frontend",
        });
        yield* effect(deleteTag, { board_id: "LPF1", tag: "ui" });
        const after = yield* effect(listBoardTags, { board_id: "LPF1" });
        return { blocking, claimedB, after, b };
      }),
    );
    expect(r.blocking).toEqual([]);
    expect(r.claimedB).toEqual([{ ticket_id: r.b, holder: "h" }]);
    expect(r.after).toEqual([{ tag: "frontend", tickets: 1 }]);
  });
});

describe("default relationship types", () => {
  test("a new board gets one type: blocks / is-blocked-by", async () => {
    const rows = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        return yield* effect(listReltypes, { board_id: "LPF1" });
      }),
    );
    expect(rows).toEqual([
      {
        board_id: "LPF1",
        id: "blocks",
        name: "blocks",
        inverse: "is-blocked-by",
      },
    ]);
  });
});
