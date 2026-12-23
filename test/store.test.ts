import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { effect } from "reylo/effect";
import { applyMigrations, dumpSchema } from "../scripts/migrations.ts";
import { SchemaOutdated, SchemaTooNew } from "../src/core/errors.ts";
import { CURRENT } from "../src/core/migrations.ts";
import { checkSchemaVersionWith } from "../src/core/schema-version.ts";
import {
  addLink,
  addTag,
  appendClaimLog,
  bumpTicketRev,
  claimTicket,
  deleteTicketClaimLog,
  getClaim,
  getTicket,
  getTicketBody,
  moveTicket,
  purgeTicket,
  setTicketArchived,
  setTicketBody,
  updateTicketTitle,
} from "../src/queries/generated.ts";
import {
  addTicket,
  NOW,
  seedBoard,
  tmpDbFile,
  withStore,
} from "./support/store.ts";

// Runs an effect that is expected to fail, returning the SqlError's reason tag and SQLite code.
const failure = <A, E, R>(e: Effect.Effect<A, E, R>) =>
  e.pipe(
    Effect.flip,
    Effect.map((err) => {
      const x = err as {
        _tag?: string;
        reason?: { _tag?: string; cause?: { code?: string } };
      };
      return {
        tag: x._tag,
        reason: x.reason?._tag,
        code: x.reason?.cause?.code,
      };
    }),
  );

const count = (table: string, where = "1 = 1") =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql.unsafe<{ n: number }>(
      `select count(*) as n from ${table} where ${where}`,
    );
    return rows[0]?.n ?? -1;
  });

describe("schema", () => {
  test("TC-DATA-001 the migrations applied to an empty database match schema.sql", () => {
    const db = new Database(":memory:");
    applyMigrations(db);
    const file = readFileSync(join(import.meta.dir, "../schema.sql"), "utf8");
    expect(file).toBe(
      `-- Generated from migrations/ by bun run db:schema. Do not edit.\n${dumpSchema(db)}`,
    );
  });
});

describe("constraints", () => {
  test("TC-DATA-005 a ticket in a missing column is rejected by the foreign key", async () => {
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        return yield* failure(addTicket("LPF1", "x", { column: "nowhere" }));
      }),
    );
    expect(r.reason).toBe("ConstraintError");
    expect(r.code).toBe("SQLITE_CONSTRAINT_FOREIGNKEY");
  });

  test("TC-DATA-006 a duplicate (board, number) is rejected", async () => {
    const sql = (n: number) =>
      `insert into tickets (id, board_id, number, title, column_id, rank, created, updated)
       values ('LPF1-dup${n}', 'LPF1', 1, 't', 'todo', 'a', 'x', 'x')`;
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const s = yield* SqlClient.SqlClient;
        yield* s.unsafe(sql(1));
        return yield* failure(s.unsafe(sql(2)));
      }),
    );
    expect(r.code).toBe("SQLITE_CONSTRAINT_UNIQUE");
  });

  test("TC-DATA-004 a STRICT column rejects the wrong type", async () => {
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const s = yield* SqlClient.SqlClient;
        return yield* failure(
          s.unsafe(
            `insert into tickets (id, board_id, number, title, column_id, rank, created, updated)
             values ('LPF1-9', 'LPF1', 'not a number', 't', 'todo', 'a', 'x', 'x')`,
          ),
        );
      }),
    );
    expect(r.reason).toBe("ConstraintError");
    expect(r.code).toBe("SQLITE_CONSTRAINT_DATATYPE");
  });

  test("TC-DATA-004 a missing NOT NULL column is rejected", async () => {
    const r = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const s = yield* SqlClient.SqlClient;
        return yield* failure(
          s.unsafe(`insert into tickets (id, board_id, number, column_id, rank, created, updated)
                    values ('LPF1-9', 'LPF1', 9, 'todo', 'a', 'x', 'x')`),
        );
      }),
    );
    expect(r.code).toBe("SQLITE_CONSTRAINT_NOTNULL");
  });
});

describe("purge", () => {
  test("TC-PRG-001 removes the ticket's body, tags, links, claim and claim log, and nothing else", async () => {
    const left = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const a = yield* addTicket("LPF1", "a", { body: "body a" });
        const b = yield* addTicket("LPF1", "b", { body: "body b" });
        for (const t of [a, b]) {
          yield* effect(addTag, { board_id: "LPF1", ticket_id: t, tag: "t" });
          yield* effect(claimTicket, { ticket_id: t, holder: "h", now: NOW });
          yield* effect(appendClaimLog, {
            ticket_id: t,
            action: "claim",
            holder: "h",
            performed_by: "h",
            at: NOW,
          });
        }
        yield* effect(addLink, { from_id: a, type: "blocks", to_id: b });
        yield* effect(deleteTicketClaimLog, { ticket_id: a });
        yield* effect(purgeTicket, { id: a });
        return {
          tickets: yield* count("tickets"),
          bodies: yield* count("ticket_bodies"),
          bodiesOfA: yield* count("ticket_bodies", `ticket_id = '${a}'`),
          tags: yield* count("tags"),
          tagsOfA: yield* count("tags", `ticket_id = '${a}'`),
          links: yield* count("links"),
          claims: yield* count("claims"),
          claimsOfA: yield* count("claims", `ticket_id = '${a}'`),
          log: yield* count("claim_log"),
          logOfA: yield* count("claim_log", `ticket_id = '${a}'`),
          boards: yield* count("boards"),
          columns: yield* count("columns"),
        };
      }),
    );
    expect(left).toEqual({
      tickets: 1,
      bodies: 1,
      bodiesOfA: 0,
      tags: 1,
      tagsOfA: 0,
      links: 0,
      claims: 1,
      claimsOfA: 0,
      log: 1,
      logOfA: 0,
      boards: 1,
      columns: 5,
    });
  });
});

describe("revisions", () => {
  test("TC-REV-002 rev goes up by one for a title, body or tag change, and not for a move, link, claim or archive", async () => {
    const revs = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const a = yield* addTicket("LPF1", "a");
        const b = yield* addTicket("LPF1", "b");
        const rev = () =>
          effect(getTicket, { id: a }).pipe(Effect.map((t) => t?.rev ?? -1));
        const out: Record<string, number> = { start: yield* rev() };

        yield* effect(updateTicketTitle, { id: a, title: "a2", now: NOW });
        out.title = yield* rev();

        yield* effect(setTicketBody, { ticket_id: a, body: "new body" });
        yield* effect(bumpTicketRev, { id: a, now: NOW });
        out.body = yield* rev();

        yield* effect(addTag, { board_id: "LPF1", ticket_id: a, tag: "x" });
        yield* effect(bumpTicketRev, { id: a, now: NOW });
        out.tag = yield* rev();

        // none of these touch rev
        yield* effect(moveTicket, {
          id: a,
          column_id: "review",
          rank: "z",
          now: NOW,
        });
        out.move = yield* rev();
        yield* effect(addLink, { from_id: a, type: "blocks", to_id: b });
        out.link = yield* rev();
        yield* effect(claimTicket, { ticket_id: a, holder: "h", now: NOW });
        out.claim = yield* rev();
        yield* effect(setTicketArchived, { id: a, archived: 1, now: NOW });
        out.archive = yield* rev();
        return out;
      }),
    );
    expect(revs).toEqual({
      start: 1,
      title: 2,
      body: 3,
      tag: 4,
      move: 4,
      link: 4,
      claim: 4,
      archive: 4,
    });
  });

  test("TC-REV-002 a title and a body change together bump rev once", async () => {
    const rev = await withStore(() =>
      Effect.gen(function* () {
        yield* seedBoard();
        const a = yield* addTicket("LPF1", "a");
        yield* effect(updateTicketTitle, { id: a, title: "a2", now: NOW });
        yield* effect(setTicketBody, { ticket_id: a, body: "b" });
        const body = yield* effect(getTicketBody, { ticket_id: a });
        expect(body?.body).toBe("b");
        return (yield* effect(getTicket, { id: a }))?.rev;
      }),
    );
    expect(rev).toBe(2);
  });
});

describe("the schema version check", () => {
  const withVersion = (version: number) =>
    withStore((_file) =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql.unsafe(`PRAGMA user_version = ${version}`);
        const before = yield* sql.unsafe<{ sql: string }>(
          "select sql from sqlite_master order by rowid",
        );
        const result = yield* Effect.flip(checkSchemaVersionWith(CURRENT));
        const after = yield* sql.unsafe<{ sql: string }>(
          "select sql from sqlite_master order by rowid",
        );
        const v = yield* sql.unsafe<{ user_version: number }>(
          "PRAGMA user_version",
        );
        return {
          result,
          unchanged: JSON.stringify(before) === JSON.stringify(after),
          version: v[0]?.user_version,
        };
      }),
    );

  test("TC-DATA-027 passes when the stored version is CURRENT", async () => {
    await withStore(() => checkSchemaVersionWith(CURRENT));
  });

  test("TC-DATA-027 fails with schema_outdated and changes nothing", async () => {
    const r = await withVersion(0);
    expect(r.result).toBeInstanceOf(SchemaOutdated);
    expect((r.result as SchemaOutdated).code).toBe("schema_outdated");
    expect(r.result).toMatchObject({ stored: 0, expected: 1 });
    expect(r.unchanged).toBe(true);
    expect(r.version).toBe(0);
  });

  test("TC-DATA-027 fails with schema_too_new and changes nothing", async () => {
    const r = await withVersion(2);
    expect(r.result).toBeInstanceOf(SchemaTooNew);
    expect((r.result as SchemaTooNew).code).toBe("schema_too_new");
    expect(r.result).toMatchObject({ stored: 2, expected: 1 });
    expect(r.unchanged).toBe(true);
    expect(r.version).toBe(2);
  });
});

describe("claims across processes", () => {
  test("TC-CONC-001 eight processes claiming one ticket: one wins, the rest get the primary key error", async () => {
    const file = tmpDbFile();
    const ticket = await withStore(
      () =>
        Effect.gen(function* () {
          yield* seedBoard();
          return yield* addTicket("LPF1", "race");
        }),
      file,
    );
    const child = join(import.meta.dir, "support/claim-child.ts");
    const procs = Array.from({ length: 8 }, (_, i) =>
      Bun.spawn(["bun", "run", child, file, ticket, `agent-${i}`], {
        stdout: "pipe",
        stderr: "pipe",
      }),
    );
    const results = await Promise.all(
      procs.map(async (p) => {
        const out = await new Response(p.stdout).text();
        await p.exited;
        return JSON.parse(out.trim().split("\n").pop() ?? "{}") as {
          won: boolean;
          holder: string;
          code?: string;
          reason?: string;
        };
      }),
    );
    const winners = results.filter((r) => r.won);
    expect(winners).toHaveLength(1);
    for (const loser of results.filter((r) => !r.won)) {
      expect(loser.reason).toBe("ConstraintError");
      expect(loser.code).toBe("SQLITE_CONSTRAINT_PRIMARYKEY");
    }
    // the stored holder is the winner
    const holder = await withStore(
      () =>
        effect(getClaim, { ticket_id: ticket, now: NOW }).pipe(
          Effect.map((c) => c?.holder),
        ),
      file,
    );
    expect(holder).toBe(winners[0]?.holder);
  });
});
