import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Query, Tickets } from "../../src/core/index.ts";
import { rawSql, seedF2, withCore } from "../support/index.ts";

describe("ranks in the core", () => {
  test("TC-RNK-008 a new ticket ranks before every ticket in its column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const before = (yield* rawSql(
          "SELECT rank FROM tickets WHERE board_id = 'LPF1' AND column_id = 'todo'",
        )) as { rank: string }[];
        const a = yield* tickets.create({ title: "A", column: "todo" });
        const b = yield* tickets.create({ title: "B", column: "review" });
        const rows = (yield* rawSql(
          "SELECT id, rank FROM tickets WHERE id IN (?, ?)",
          [a.id, b.id],
        )) as { id: string; rank: string }[];
        const rankOf = (id: string) =>
          rows.find((r) => r.id === id)?.rank as string;
        for (const r of before) expect(rankOf(a.id) < r.rank).toBe(true);
        // Any valid first rank: non-empty, base-36, and not ending in "0".
        const first = rankOf(b.id);
        expect(first).toMatch(/^[0-9a-z]+$/);
        expect(first.endsWith("0")).toBe(false);
      }),
    ));

  test("TC-RNK-009 board order is column position, then rank", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const query = yield* Query;
        yield* boards.reorderColumn({
          board: "LPF1",
          column: "todo",
          position: 0,
        });
        const { tickets } = yield* query.list({ board: "LPF1" });
        // todo first (LPF1-2, LPF1-3), then backlog (LPF1-1), then in-progress (LPF1-4).
        expect(tickets.map((t: { id: string }) => t.id)).toEqual([
          "LPF1-2",
          "LPF1-3",
          "LPF1-1",
          "LPF1-4",
        ]);
      }),
    ));
});
