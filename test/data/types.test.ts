import { describe, expect, expectTypeOf, test } from "bun:test";
import { Effect } from "effect";
import { effect } from "reylo/effect";
import {
  addLink,
  blockingPath,
  createTicket,
  getTicket,
  type listTickets,
  nextTicketNumber,
} from "../../src/queries/generated.ts";
import { rawSql, seedF2, T0, withCore } from "../support/index.ts";

describe("generated types", () => {
  test("TC-DATA-033 RETURNING, recursive queries and STRICT columns type correctly", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const n = yield* effect(nextTicketNumber, { id: "LPF1" });
        const ticket = yield* effect(createTicket, {
          id: "LPF1-5",
          board_id: "LPF1",
          number: n?.next_number ?? 5,
          title: "Five",
          column_id: "todo",
          rank: "z",
          now: T0,
        });
        const got = yield* effect(getTicket, { id: "LPF1-5" });
        for (const [from, to] of [
          ["LPF1-1", "LPF1-2"],
          ["LPF1-2", "LPF1-3"],
        ] as const)
          yield* effect(addLink, {
            from_id: from,
            type: "depends-on",
            to_id: to,
          });
        const path = yield* effect(blockingPath, {
          start: "LPF1-1",
          board_id: "LPF1",
          target: "LPF1-3",
        });
        const types = yield* rawSql<{ t: string }>(
          "select typeof(rev) as t from tickets where id = 'LPF1-5'",
        );
        return { ticket, got, path, types };
      }),
    );
    expect(r.ticket).toMatchObject({
      id: "LPF1-5",
      board_id: "LPF1",
      number: 5,
      title: "Five",
      column_id: "todo",
      rank: "z",
    });
    expect(r.got?.id).toBe("LPF1-5");
    expect(r.types[0]?.t).toBe("integer");
    expect(r.path?.path).toBe(",LPF1-1,LPF1-2,LPF1-3,");
    // Compile-time: a number column is number, a nullable text column is string | null.
    const row = r.got;
    if (row) {
      expectTypeOf(row.rev).toEqualTypeOf<number>();
      expectTypeOf(row.id).toEqualTypeOf<string>();
    }
    // Nullable column: claim_holder is null when the ticket is unclaimed.
    expectTypeOf<listTickets.Row["claim_holder"]>().toEqualTypeOf<
      string | null
    >();
  });
});
