import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  deleteBoardVia,
  rawSql,
  seedExtras,
  seedF2,
  seedF3,
  snapshot,
  withCore,
} from "../support/index.ts";

type Rows = Record<string, Record<string, unknown>[]>;

/**
 * Every row of every table that belongs to `board`: a row counts when one of its
 * ID columns (`id`, or any `*_id` column such as board_id, ticket_id, from_id,
 * to_id) is the board ID or starts with `<board>-` (ticket IDs). Free-text
 * columns are not checked, so a title that starts with `<board>-` does not count.
 * Keeps each table's row order, so a change in any table shows up.
 */
const isIdColumn = (name: string) => name === "id" || name.endsWith("_id");

const forBoard = (snap: Rows, board: string) =>
  Object.fromEntries(
    Object.entries(snap).map(([table, rows]) => [
      table,
      rows.filter((row) =>
        Object.entries(row).some(
          ([column, v]) =>
            isIdColumn(column) &&
            typeof v === "string" &&
            (v === board || v.startsWith(`${board}-`)),
        ),
      ),
    ]),
  );

const n = (sql: string) =>
  Effect.map(rawSql<{ n: number }>(sql), (r) => r[0]?.n ?? -1);

describe("cascades", () => {
  test("TC-DATA-009 deleting a board cascades to everything under it", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* seedExtras("LPF1");
        yield* seedExtras("OT1");
        // OT1 needs a second ticket for seedExtras links: seedExtras uses -1 and -2.
        const counters = yield* snapshot(["board_id_counters"]);
        const ot = yield* snapshot();
        const otRows = forBoard(ot, "OT1");
        yield* deleteBoardVia("LPF1");
        const after = yield* snapshot();
        return {
          counters,
          afterCounters: { board_id_counters: after.board_id_counters },
          counts: {
            boards: yield* n(
              "select count(*) as n from boards where id = 'LPF1'",
            ),
            columns: yield* n(
              "select count(*) as n from columns where board_id = 'LPF1'",
            ),
            reltypes: yield* n(
              "select count(*) as n from reltypes where board_id = 'LPF1'",
            ),
            tickets: yield* n(
              "select count(*) as n from tickets where board_id = 'LPF1'",
            ),
            bodies: yield* n(
              "select count(*) as n from ticket_bodies where ticket_id like 'LPF1-%'",
            ),
            tags: yield* n(
              "select count(*) as n from tags where board_id = 'LPF1'",
            ),
            links: yield* n(
              "select count(*) as n from links where from_id like 'LPF1-%' or to_id like 'LPF1-%'",
            ),
            claims: yield* n(
              "select count(*) as n from claims where ticket_id like 'LPF1-%'",
            ),
            log: yield* n(
              "select count(*) as n from claim_log where ticket_id like 'LPF1-%'",
            ),
          },
          otAfter: forBoard(after, "OT1"),
          otRows,
        };
      }),
    );
    expect(r.afterCounters).toEqual({
      board_id_counters: r.counters.board_id_counters,
    });
    for (const [k, v] of Object.entries(r.counts))
      expect([k, v]).toEqual([k, 0]);
    expect(r.otAfter).toEqual(r.otRows);
  });

  test("TC-DATA-010 cascades from ticket delete: body, tags, links both ways, claim", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const sql = (q: string, p: (string | number)[] = []) => rawSql(q, p);
        yield* sql(
          "update ticket_bodies set body = 'b' where ticket_id = 'LPF1-2'",
        );
        yield* sql(
          "insert into tags (board_id, ticket_id, tag) values ('LPF1', 'LPF1-2', 'auth')",
        );
        yield* sql(
          "insert into links (from_id, type, to_id) values ('LPF1-2', 'relates-to', 'LPF1-3')",
        );
        yield* sql(
          "insert into links (from_id, type, to_id) values ('LPF1-1', 'relates-to', 'LPF1-2')",
        );
        yield* sql(
          "insert into claims (ticket_id, holder, claimed_at) values ('LPF1-2', 'agent-a', '2026-12-18T10:00:00Z')",
        );
        for (const a of ["claim", "release"])
          yield* sql(
            "insert into claim_log (ticket_id, action, holder, performed_by, at) values ('LPF1-2', ?, 'agent-a', 'agent-a', '2026-12-18T10:00:00Z')",
            [a],
          );
        const before = yield* snapshot(["tickets", "ticket_bodies"]);
        yield* sql("delete from tickets where id = 'LPF1-2'");
        const after = yield* snapshot(["tickets", "ticket_bodies"]);
        return {
          before,
          after,
          body: yield* n(
            "select count(*) as n from ticket_bodies where ticket_id = 'LPF1-2'",
          ),
          tags: yield* n(
            "select count(*) as n from tags where ticket_id = 'LPF1-2'",
          ),
          links: yield* n(
            "select count(*) as n from links where from_id = 'LPF1-2' or to_id = 'LPF1-2'",
          ),
          claim: yield* n(
            "select count(*) as n from claims where ticket_id = 'LPF1-2'",
          ),
          log: yield* n(
            "select count(*) as n from claim_log where ticket_id = 'LPF1-2'",
          ),
        };
      }),
    );
    expect([r.body, r.tags, r.links, r.claim]).toEqual([0, 0, 0, 0]);
    expect(r.log).toBe(2);
    const others = (s: typeof r.before) => ({
      tickets: s.tickets?.filter((t) => t.id !== "LPF1-2"),
      ticket_bodies: s.ticket_bodies?.filter((t) => t.ticket_id !== "LPF1-2"),
    });
    expect(others(r.after)).toEqual(others(r.before));
  });
});
