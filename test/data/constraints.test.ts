import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { effect } from "reylo/effect";
import { claimTicket } from "../../src/queries/generated.ts";
import {
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  sqlFailure,
  T0,
  withCore,
} from "../support/index.ts";

const insertTicket = (id: string, number: number, column: string) =>
  rawSql(
    `insert into tickets (id, board_id, number, title, column_id, rank, created, updated)
     values (?, 'LPF1', ?, 't', ?, 'z', ?, ?)`,
    [id, number, column, T0, T0],
  );

const count = (table: string) =>
  Effect.map(
    rawSql<{ n: number }>(`select count(*) as n from ${table}`),
    (r) => r[0]?.n ?? -1,
  );

describe("constraints", () => {
  test("TC-DATA-005 a foreign key rejects a ticket in a missing column", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const f = yield* sqlFailure(insertTicket("LPF1-1", 1, "nope"));
        return { f, n: yield* count("tickets") };
      }),
    );
    expect(r.f.tag).toBe("SqlError");
    expect(r.f.code).toBe("SQLITE_CONSTRAINT_FOREIGNKEY");
    expect(r.n).toBe(0);
  });

  test("TC-DATA-006 a duplicate (board_id, number) is rejected", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const f = yield* sqlFailure(insertTicket("LPF1-dup", 1, "todo"));
        return { f, n: yield* count("tickets") };
      }),
    );
    expect(r.f.code).toBe("SQLITE_CONSTRAINT_UNIQUE");
    expect(r.n).toBe(4);
  });

  test("TC-DATA-007 a duplicate board name is rejected", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const f = yield* sqlFailure(
          rawSql("insert into boards (id, name, created) values ('X1', ?, ?)", [
            "Learning Platform FE",
            T0,
          ]),
        );
        return { f, n: yield* count("boards") };
      }),
    );
    expect(r.f.code).toBe("SQLITE_CONSTRAINT_UNIQUE");
    expect(r.f.message).toContain("boards.name");
    expect(r.n).toBe(1);
  });

  test("TC-DATA-035 a column position is unique per board", async () => {
    const f = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        return yield* sqlFailure(
          rawSql(
            "insert into columns (board_id, id, name, position, done, auto_release) values ('LPF1', 'qa', 'QA', 1, 0, 0)",
          ),
        );
      }),
    );
    expect(f.code).toBe("SQLITE_CONSTRAINT_UNIQUE");
  });

  test("TC-DATA-011 claim_log has no foreign key", async () => {
    const rows = await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* rawSql(
          "insert into claim_log (ticket_id, action, holder, performed_by, at) values ('LPF1-99', 'claim', 'a', 'a', ?)",
          [T0],
        );
        return yield* rawSql<{ ticket_id: string }>(
          "select ticket_id from claim_log",
        );
      }),
    );
    expect(rows).toEqual([{ ticket_id: "LPF1-99" }]);
  });

  test("TC-DATA-012 the primary key on claims allows one claim per ticket", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* effect(claimTicket, {
          ticket_id: "LPF1-1",
          holder: "agent-a",
          now: T0,
        });
        const f = yield* sqlFailure(
          effect(claimTicket, {
            ticket_id: "LPF1-1",
            holder: "agent-b",
            now: T0,
          }),
        );
        return { f, n: yield* count("claims") };
      }),
    );
    expect(r.f.tag).toBe("SqlError");
    expect(r.f.reason).toBe("ConstraintError");
    expect(r.f.code).toBe("SQLITE_CONSTRAINT_PRIMARYKEY");
    expect(r.n).toBe(1);
  });

  test("TC-DATA-013 tag and link primary keys reject duplicates", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const tag = (board: string, ticket: string) =>
          rawSql(
            "insert into tags (board_id, ticket_id, tag) values (?, ?, 'auth')",
            [board, ticket],
          );
        const link = rawSql(
          "insert into links (from_id, type, to_id) values ('LPF1-1', 'relates-to', 'LPF1-2')",
        );
        yield* tag("LPF1", "LPF1-1");
        const dupTag = yield* sqlFailure(tag("LPF1", "LPF1-1"));
        yield* link;
        const dupLink = yield* sqlFailure(link);
        yield* tag("OT1", "OT1-1");
        return { dupTag, dupLink, tags: yield* count("tags") };
      }),
    );
    expect(r.dupTag.code).toBe("SQLITE_CONSTRAINT_PRIMARYKEY");
    expect(r.dupLink.code).toBe("SQLITE_CONSTRAINT_PRIMARYKEY");
    expect(r.tags).toBe(2);
  });
});
