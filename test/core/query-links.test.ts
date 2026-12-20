import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Links, Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  rawSql,
  seedF2,
  seedF3,
  withCore,
} from "../support/index.ts";

// Pre of TC-QRY-030: F2 + implements type + three links.
const setup = () =>
  Effect.gen(function* () {
    yield* seedF2();
    const boards = yield* Boards;
    const links = yield* Links;
    yield* boards.addRelType({
      board: "LPF1",
      id: "implements",
      inverse: "is-implemented-by",
    });
    yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
    yield* links.link({ from: "LPF1-4", type: "blocks", to: "LPF1-3" });
    yield* links.link({ from: "LPF1-1", type: "implements", to: "LPF1-3" });
  });

const list = (filters: Record<string, unknown>) =>
  Effect.gen(function* () {
    const query = yield* Query;
    const page = yield* query.list({ board: "LPF1", ...filters } as never);
    return page.tickets.map((t) => t.id);
  });

describe("list_tickets link filters", () => {
  test("TC-QRY-030 has_link needs every listed type", () =>
    withCore(
      Effect.gen(function* () {
        yield* setup();
        expect(yield* list({ has_link: ["blocks"] })).toEqual([
          "LPF1-1",
          "LPF1-4",
        ]);
        expect(yield* list({ has_link: ["is-blocked-by"] })).toEqual([
          "LPF1-2",
          "LPF1-3",
        ]);
        expect(yield* list({ has_link: ["blocks", "implements"] })).toEqual([
          "LPF1-1",
        ]);
        expect(
          yield* list({ has_link: ["is-blocked-by", "is-implemented-by"] }),
        ).toEqual(["LPF1-3"]);
        expect(yield* list({ has_link: ["blocks", "is-blocked-by"] })).toEqual(
          [],
        );
        expect(yield* list({ has_link: [] })).toEqual([
          "LPF1-1",
          "LPF1-2",
          "LPF1-3",
          "LPF1-4",
        ]);
      }),
    ));

  test("TC-QRY-031 no_link excludes a ticket with any listed type", () =>
    withCore(
      Effect.gen(function* () {
        yield* setup();
        expect(yield* list({ no_link: ["blocks"] })).toEqual([
          "LPF1-2",
          "LPF1-3",
        ]);
        expect(yield* list({ no_link: ["is-blocked-by"] })).toEqual([
          "LPF1-1",
          "LPF1-4",
        ]);
        expect(yield* list({ no_link: ["blocks", "is-blocked-by"] })).toEqual(
          [],
        );
        expect(yield* list({ no_link: ["implements"] })).toEqual([
          "LPF1-2",
          "LPF1-3",
          "LPF1-4",
        ]);
        expect((yield* list({ no_link: [] })).length).toBe(4);
      }),
    ));

  test("TC-QRY-032 link filters combine with each other and other filters", () =>
    withCore(
      Effect.gen(function* () {
        yield* setup();
        const tickets = yield* Tickets;
        yield* tickets.update({ id: "LPF1-1", tags_add: ["a"] });
        const both = { has_link: ["blocks"], no_link: ["is-blocked-by"] };
        expect(yield* list(both)).toEqual(["LPF1-1", "LPF1-4"]);
        expect(yield* list({ ...both, column: "backlog" })).toEqual(["LPF1-1"]);
        expect(yield* list({ has_link: ["blocks"], tags: ["a"] })).toEqual([
          "LPF1-1",
        ]);
        yield* claimAs("LPF1-4", "agent-a");
        expect(yield* list({ has_link: ["blocks"], claimed: true })).toEqual([
          "LPF1-4",
        ]);
        const query = yield* Query;
        const p1 = yield* query.list({
          board: "LPF1",
          has_link: ["blocks"],
          limit: 1,
        } as never);
        expect(p1.tickets.map((t) => t.id)).toEqual(["LPF1-1"]);
        const p2 = yield* query.list({
          board: "LPF1",
          has_link: ["blocks"],
          limit: 1,
          cursor: p1.next_cursor,
        } as never);
        expect(p2.tickets.map((t) => t.id)).toEqual(["LPF1-4"]);
        expect(p2.next_cursor).toBeUndefined();
        // a cursor does not carry over to other link filters
        const bad = yield* Effect.flip(
          query.list({
            board: "LPF1",
            has_link: ["implements"],
            limit: 1,
            cursor: p1.next_cursor,
          } as never),
        );
        expect((bad as { code: string }).code).toBe("invalid_input");
      }),
    ));

  test("TC-QRY-033 only an archived or purged blocker stops blocking", () =>
    withCore(
      Effect.gen(function* () {
        yield* setup();
        const tickets = yield* Tickets;
        const links = yield* Links;
        const f = {
          column: "todo",
          claimed: false,
          no_link: ["is-blocked-by"],
        };
        expect(yield* list(f)).toEqual([]);
        yield* tickets.move({ id: "LPF1-4", column: "done" });
        expect(yield* list(f)).toEqual([]);
        yield* tickets.archive({ id: "LPF1-1" });
        yield* tickets.archive({ id: "LPF1-4" });
        expect(yield* list(f)).toEqual(["LPF1-2", "LPF1-3"]);
        yield* links.link({
          from: "LPF1-2",
          type: "is-blocked-by",
          to: "LPF1-3",
        });
        expect(yield* list(f)).toEqual(["LPF1-3"]);
        yield* tickets.purge({ id: "LPF1-3" });
        expect(yield* list(f)).toEqual(["LPF1-2"]);
        expect(yield* rawSql("select * from links")).toEqual([]);
      }),
    ));

  test("TC-QRY-034 type names, errors and the board rule", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const boards = yield* Boards;
        yield* boards.addRelType({ board: "OT1", id: "x", inverse: "y" });
        const query = yield* Query;
        for (const f of [
          { has_link: ["nope"] },
          { no_link: ["nope"] },
          { has_link: ["blocks", "nope"] },
          { has_link: ["x"] },
        ]) {
          const e = yield* Effect.flip(
            query.list({ board: "LPF1", ...f } as never),
          );
          expect((e as { code: string }).code).toBe("reltype_not_found");
        }
        const e = yield* Effect.flip(
          query.list({ has_link: ["blocks"] } as never),
        );
        expect((e as { code: string }).code).toBe("board_required");
      }),
    ));

  test("TC-QRY-035 link filters on archived lists", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* tickets.archive({ id: "LPF1-3" });
        yield* tickets.archive({ id: "LPF1-4" });
        expect(yield* list({ archived: true, has_link: ["blocks"] })).toEqual(
          [],
        );
        expect(yield* list({ archived: true, no_link: ["blocks"] })).toEqual([
          "LPF1-3",
          "LPF1-4",
        ]);
        expect(yield* list({ no_link: ["blocks"] })).toEqual(["LPF1-2"]);
      }),
    ));

  test("TC-QRY-036 two agents pick the same listed ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const f = {
          column: "todo",
          claimed: false,
          no_link: ["is-blocked-by"],
          limit: 1,
        };
        const a = yield* list(f);
        const b = yield* list(f);
        expect(a).toEqual(["LPF1-2"]);
        expect(b).toEqual(a);
        yield* claimAs("LPF1-2", "agent-a");
        yield* expectError(claimAs("LPF1-2", "agent-b"), "already_claimed");
        expect(yield* list(f)).toEqual(["LPF1-3"]);
        yield* claimAs("LPF1-3", "agent-b");
      }),
    ));
});
