import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Query, Tickets } from "../../src/core/index.ts";
import { seedF2, snapshot, withCore } from "../support/index.ts";

const tag = (e: unknown) => (e as { _tag: string })._tag;
const ids = (r: { tickets: { id: string }[] }) => r.tickets.map((t) => t.id);

describe("moveTicket placement", () => {
  test("TC-TKT-027 moveTicket placement", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const query = yield* Query;
        const rv = yield* tickets.create({
          title: "review one",
          column: "review",
        });
        const order = (column: string) =>
          query.list({ board: "LPF1", column }).pipe(Effect.map(ids));

        yield* tickets.move({ id: "LPF1-1", column: "todo" });
        expect((yield* order("todo")).at(-1)).toBe("LPF1-1");

        yield* tickets.move({ id: "LPF1-1", column: "todo", before: "LPF1-3" });
        const list = yield* order("todo");
        expect(list.indexOf("LPF1-1") + 1).toBe(list.indexOf("LPF1-3"));

        const check = (
          input: Omit<Parameters<typeof tickets.move>[0], "id">,
          expected: string,
        ) =>
          Effect.gen(function* () {
            const before = yield* snapshot();
            const e = yield* tickets
              .move({ id: "LPF1-1", ...input })
              .pipe(Effect.flip);
            expect(tag(e)).toBe(expected);
            expect(yield* snapshot()).toEqual(before); // OQ-9
          });
        yield* check(
          { column: "todo", before: "LPF1-3", after: "LPF1-2" },
          "InvalidInput",
        );
        yield* check({ column: "todo", before: rv.id }, "InvalidInput");
        yield* check({ column: "todo", before: "LPF1-99" }, "TicketNotFound");
        yield* check({ column: "todo", before: "LPF1-1" }, "InvalidInput"); // OQ-35
        // There is no `position` input: it is rejected and nothing changes.
        yield* check(
          // @ts-expect-error position is not part of the move input
          { column: "todo", position: 0 },
          "InvalidInput",
        );
      }),
    ));
});
