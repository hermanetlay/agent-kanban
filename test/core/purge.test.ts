import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Claims, Links, Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  expectFault,
  rawSql,
  seedF2,
  snapshot,
  withCore,
} from "../support/index.ts";

type Row = Record<string, unknown>;
const TABLES = [
  "tickets",
  "ticket_bodies",
  "tags",
  "links",
  "claims",
  "claim_log",
] as const;

const belongsTo = (id: string) => (r: Row) =>
  r.id === id || r.ticket_id === id || r.from_id === id || r.to_id === id;

/** Asserts `id` has no row left in any table and every other row is unchanged. */
const expectPurged = (
  before: Record<string, Row[]>,
  after: Record<string, Row[]>,
  id: string,
) => {
  const own = belongsTo(id);
  for (const t of TABLES) {
    expect((after[t] ?? []).filter(own)).toEqual([]);
    expect(after[t]).toEqual((before[t] ?? []).filter((r) => !own(r)));
  }
};

describe("purge", () => {
  test("TC-PRG-001 purge removes the ticket and everything of its own", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        const claims = yield* Claims;
        yield* tickets.update({
          id: "LPF1-2",
          body: "b",
          tags_add: ["x", "y"],
        });
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* links.link({ from: "LPF1-2", type: "blocks", to: "LPF1-3" });
        // five log rows for LPF1-2: claim, release, claim, release, and the live claim
        yield* claimAs("LPF1-2", "agent-a");
        yield* claims.release({ id: "LPF1-2", holder: "agent-a" });
        yield* claimAs("LPF1-2", "agent-a");
        yield* claims.release({ id: "LPF1-2", holder: "agent-a" });
        yield* claimAs("LPF1-2", "agent-b"); // live claim, purged with the ticket
        yield* claimAs("LPF1-3", "agent-a");
        yield* claims.release({ id: "LPF1-3", holder: "agent-a" });

        const before = yield* snapshot([...TABLES]);
        yield* tickets.purge({ id: "LPF1-2" });
        const after = yield* snapshot([...TABLES]);

        const own = (r: Row) =>
          r.id === "LPF1-2" ||
          r.ticket_id === "LPF1-2" ||
          r.from_id === "LPF1-2" ||
          r.to_id === "LPF1-2";
        for (const t of TABLES) {
          expect((after[t] as Row[]).filter(own)).toEqual([]);
          expect(after[t]).toEqual((before[t] as Row[]).filter((r) => !own(r)));
        }
        const log = yield* rawSql(
          "SELECT 1 FROM claim_log WHERE ticket_id = 'LPF1-2'",
        );
        expect((log as unknown[]).length).toBe(0);
      }),
    ));

  test("TC-PRG-002 a purged number is never reused", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.purge({ id: "LPF1-4" });
        const created = (yield* tickets.create({
          board: "LPF1",
          title: "After purge",
        })) as { id: string };
        expect(created.id).toBe("LPF1-5");
      }),
    ));

  test("TC-PRG-003 purge of an unknown ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        yield* expectError(
          tickets.purge({ id: "LPF1-99" }),
          "ticket_not_found",
          {
            exit: 11,
          },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-PRG-004 purge archived and not-archived tickets", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        for (const id of ["LPF1-2", "LPF1-3"]) {
          yield* tickets.update({
            id,
            body: `body of ${id}`,
            tags_add: [id === "LPF1-2" ? "a" : "b"],
          });
          yield* links.link({ from: "LPF1-1", type: "blocks", to: id });
          yield* claimAs(id, id === "LPF1-2" ? "agent-a" : "agent-b");
          // A re-claim keeps the claim row and adds a second log row.
          yield* claimAs(id, id === "LPF1-2" ? "agent-a" : "agent-b");
        }
        yield* tickets.archive({ id: "LPF1-2" });
        const archived = (yield* tickets.get({ id: "LPF1-2" })) as {
          archived: boolean;
        };
        const open = (yield* tickets.get({ id: "LPF1-3" })) as {
          archived: boolean;
        };
        expect(archived.archived).toBe(true);
        expect(open.archived).toBe(false);

        const before = yield* snapshot([...TABLES]);
        yield* tickets.purge({ id: "LPF1-2" });
        const afterArchived = yield* snapshot([...TABLES]);
        expectPurged(before, afterArchived, "LPF1-2");

        // The not-archived ticket purges too, without being archived first.
        yield* tickets.purge({ id: "LPF1-3" });
        const afterOpen = yield* snapshot([...TABLES]);
        expectPurged(afterArchived, afterOpen, "LPF1-3");
      }),
    ));

  test("TC-PRG-005 purge makes dependents eligible", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        yield* links.link({ from: "LPF1-4", type: "blocks", to: "LPF1-1" });
        const before = (yield* tickets.get({ id: "LPF1-1" })) as {
          links: { type: string; to: string }[];
        };
        expect(before.links).toContainEqual({
          type: "is-blocked-by",
          to: "LPF1-4",
        });

        yield* tickets.purge({ id: "LPF1-4" });
        expect(yield* rawSql("SELECT * FROM links")).toEqual([]);
        const after = (yield* tickets.get({ id: "LPF1-1" })) as {
          links: { type: string; to: string }[];
        };
        expect(after.links).toEqual([]);
      }),
    ));

  test("TC-PRG-006 purged ticket's claim leaves the board release", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        const tickets = yield* Tickets;
        const claims = yield* Claims;
        yield* tickets.purge({ id: "LPF1-2" });
        const released = yield* claims.releaseBoard({
          board: "LPF1",
          holder: "agent-a",
        });
        expect(released).toEqual([]);
      }),
    ));

  test("TC-PRG-007 a failed purge changes nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        yield* tickets.update({
          id: "LPF1-2",
          body: "body",
          tags_add: ["a"],
        });
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* claimAs("LPF1-2", "agent-a");
        const before = yield* snapshot();
        yield* expectFault(tickets.purge({ id: "LPF1-2" }));
        expect(yield* snapshot()).toEqual(before);
        const log = yield* rawSql(
          "SELECT 1 FROM claim_log WHERE ticket_id = 'LPF1-2'",
        );
        expect(log.length).toBeGreaterThan(0);
      }),
      { fault: "tickets.purge.after-body-delete" },
    ));

  test("TC-PRG-008 an archived ticket can still be read and exported", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        // LPF1-3 depends on LPF1-2 before the archive; archiving removes the link.
        yield* links.link({ from: "LPF1-2", type: "blocks", to: "LPF1-3" });
        yield* tickets.archive({ id: "LPF1-2" });

        const archived = (yield* tickets.get({ id: "LPF1-2" })) as {
          id: string;
          archived: boolean;
          links: { type: string; to: string }[];
        };
        expect(archived.id).toBe("LPF1-2");
        expect(archived.archived).toBe(true);
        expect(archived.links).toEqual([]);
        const text = yield* tickets.export({ id: "LPF1-2" });
        expect(text).toContain("archived: true");
        expect(text).not.toContain("blocks");

        const dependent = (yield* tickets.get({ id: "LPF1-3" })) as {
          links: { type: string; to: string }[];
        };
        expect(dependent.links).toEqual([]);
      }),
    ));

  test("TC-PRG-009 there is no way to un-archive", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const query = yield* Query;
        yield* tickets.archive({ id: "LPF1-2" });
        const text = (yield* tickets.export({ id: "LPF1-2" })).replace(
          "archived: true",
          "archived: false",
        );
        expect(text).toContain("archived: false");
        const result = (yield* tickets.updateFromMarkdown({
          id: "LPF1-2",
          text,
        })) as { warnings: string[] };
        expect(result.warnings).toHaveLength(1);
        expect(String(result.warnings[0])).toContain("archived");

        const ticket = (yield* tickets.get({ id: "LPF1-2" })) as {
          archived: boolean;
        };
        expect(ticket.archived).toBe(true);
        const page = (yield* query.list({ board: "LPF1" })) as {
          tickets: { id: string }[];
        };
        expect(page.tickets.map((t) => t.id)).not.toContain("LPF1-2");
      }),
    ));

  test("TC-PRG-011 purge a claimed ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        yield* claimAs("LPF1-2", "agent-a"); // re-claim: two log rows
        const tickets = yield* Tickets;
        const log = yield* rawSql(
          "SELECT * FROM claim_log WHERE ticket_id = ?",
          ["LPF1-2"],
        );
        expect(log).toHaveLength(2);

        const before = yield* snapshot([...TABLES]);
        // Purge takes no holder and checks no claim: another caller's purge works.
        yield* tickets.purge({ id: "LPF1-2" });
        const after = yield* snapshot([...TABLES]);
        expectPurged(before, after, "LPF1-2");
        expect(
          yield* rawSql("SELECT * FROM claim_log WHERE ticket_id = ?", [
            "LPF1-2",
          ]),
        ).toHaveLength(0);
      }),
    ));
});
