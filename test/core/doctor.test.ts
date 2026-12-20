import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { Boards, CoreLive, Doctor, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  copyStore,
  corruptPage,
  expectError,
  expectFault,
  rawFkOff,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  tmpKbHome,
  withCore,
} from "../support/index.ts";

// OQ-47: a run lists the findings found before any fix; each has `fixed` (false on a
// run without fix). The exit code is 60 while any finding is not fixed (RFC-0005 §7).
type Finding = { check: string; board_id?: string; fixed: boolean };
const exitOf = (r: { findings: readonly Finding[] }) =>
  r.findings.some((f) => !f.fixed) ? 60 : 0;
/** A fix run where every finding it lists was fixed. */
const expectAllFixed = (r: { findings: readonly Finding[] }) => {
  expect(r.findings.length).toBeGreaterThan(0);
  for (const f of r.findings) expect(f.fixed).toBe(true);
  expect(exitOf(r)).toBe(0);
};
const rank = (n: number) => "a".repeat(n);
const countRows = (table: string) =>
  rawSql<{ n: number }>(`select count(*) as n from ${table}`).pipe(
    Effect.map((rows) => rows[0]?.n ?? 0),
  );

describe("doctor", () => {
  test.each([0, 2])(
    "TC-VER-010 doctor is also behind the check (user_version %i)",
    (v) =>
      withCore(
        Effect.gen(function* () {
          const doctor = yield* Doctor;
          yield* seedF2();
          yield* rawSql(`PRAGMA user_version = ${v}`);
          const before = yield* snapshot();
          yield* expectError(
            doctor.run({ fix: true }),
            v === 0 ? "schema_outdated" : "schema_too_new",
            { exit: v === 0 ? 30 : 31 },
          );
          expect(yield* snapshot()).toEqual(before);
        }),
      ),
  );

  test("TC-DOC-001 A clean store has no findings", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        yield* seedF3();
        for (const fix of [false, true]) {
          const r = yield* doctor.run({ fix });
          expect(r.findings).toEqual([]);
          expect(exitOf(r)).toBe(0);
        }
      }),
    ));

  test("TC-DOC-002 integrity_check problem", async () => {
    const file = await copyStore(seedF2);
    corruptPage(file);
    for (const fix of [false, true]) {
      await withCore(
        Effect.gen(function* () {
          const doctor = yield* Doctor;
          const r = yield* doctor.run({ fix });
          expect(r.findings.map((f) => f.check)).toContain("integrity_check");
          expect(JSON.stringify(r.findings)).toMatch(/backup/i);
          for (const f of r.findings) expect(f.fixed).toBe(false);
          expect(exitOf(r)).toBe(60);
        }),
        { file },
      );
    }
  });

  test("TC-DOC-003 A row pointing at nothing", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        yield* seedF2();
        yield* rawFkOff(
          "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
        );
        const before = yield* countRows("tags");
        for (const fix of [false, true]) {
          const r = yield* doctor.run({ fix });
          expect(r.findings.map((f) => f.check)).toContain("foreign_key_check");
          for (const f of r.findings) expect(f.fixed).toBe(false);
        }
        expect(yield* countRows("tags")).toBe(before);
      }),
    ));

  test("TC-DOC-004 A ticket with no body row", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        yield* seedF2();
        yield* rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'");
        expect(exitOf(yield* doctor.run({ fix: false }))).toBe(60);
        expectAllFixed(yield* doctor.run({ fix: true }));
        const rows = yield* rawSql(
          "select body from ticket_bodies where ticket_id = 'LPF1-2'",
        );
        expect(rows).toEqual([{ body: "" }]);
        expect(exitOf(yield* doctor.run({ fix: false }))).toBe(0);
      }),
    ));

  test("TC-DOC-005 next_number behind the highest number", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        const tickets = yield* Tickets;
        yield* seedF2();
        yield* rawSql("update boards set next_number = 2 where id = 'LPF1'");
        const r = yield* doctor.run({ fix: false });
        expect(r.findings.length).toBeGreaterThan(0);
        expect(exitOf(r)).toBe(60);
        expectAllFixed(yield* doctor.run({ fix: true }));
        const [b] = yield* rawSql<{ next_number: number }>(
          "select next_number from boards where id = 'LPF1'",
        );
        expect(b?.next_number).toBe(4);
        const t = yield* tickets.create({ board: "LPF1", title: "new" });
        expect(t.id).toBe("LPF1-5");
        const r2 = yield* doctor.run({ fix: false });
        expect(r2.findings).toEqual([]);
        expect(exitOf(r2)).toBe(0);
      }),
    ));

  test("TC-DOC-006 A long rank", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        yield* seedF2();
        const others = yield* rawSql(
          "select id, rank from tickets where id in ('LPF1-1','LPF1-4') order by id",
        );
        yield* rawSql(
          `update tickets set rank = '${rank(32)}a' where id = 'LPF1-2'`,
        );
        yield* rawSql(
          `update tickets set rank = '${rank(32)}b' where id = 'LPF1-3'`,
        );
        const r = yield* doctor.run({ fix: false });
        expect(r.findings.length).toBeGreaterThan(0);
        expect(exitOf(r)).toBe(60);
        expectAllFixed(yield* doctor.run({ fix: true }));
        const todo = yield* rawSql<{ id: string; rank: string }>(
          "select id, rank from tickets where column_id = 'todo' order by rank",
        );
        expect(todo.map((t) => t.id)).toEqual(["LPF1-2", "LPF1-3"]);
        for (const t of todo) expect(t.rank.length).toBeLessThanOrEqual(32);
        expect(todo[0]?.rank).not.toBe(todo[1]?.rank);
        expect(
          yield* rawSql(
            "select id, rank from tickets where id in ('LPF1-1','LPF1-4') order by id",
          ),
        ).toEqual(others);
        const r2 = yield* doctor.run({ fix: false });
        expect(r2.findings).toEqual([]);
        expect(exitOf(r2)).toBe(0);
      }),
    ));

  test.each([
    [32, 0],
    [33, 1],
  ])(
    "TC-DOC-007 The rank length boundary (%i chars -> %i findings)",
    (len, n) =>
      withCore(
        Effect.gen(function* () {
          const doctor = yield* Doctor;
          yield* seedF2();
          yield* rawSql(
            `update tickets set rank = '${rank(len)}' where id = 'LPF1-2'`,
          );
          const r = yield* doctor.run({ fix: false });
          expect(r.findings.length).toBe(n);
        }),
      ),
  );

  test("TC-DOC-008 Several findings", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        yield* seedF3();
        yield* rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'");
        yield* rawSql("update boards set next_number = 2 where id = 'LPF1'");
        yield* rawSql(
          `update tickets set rank = '${rank(40)}' where id = 'LPF1-3'`,
        );
        yield* rawFkOff(
          "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
        );
        const r0 = yield* doctor.run({ fix: false });
        expect(exitOf(r0)).toBe(60);
        const checks = r0.findings.map((f) => f.check);
        expect(checks.length).toBe(4);
        expect(checks).toContain("foreign_key_check");
        for (const check of checks) expect(check.length).toBeGreaterThan(0);
        const fx = yield* doctor.run({ fix: true });
        expect(fx.findings.map((f) => f.check).sort()).toEqual(
          [...checks].sort(),
        );
        expect(fx.findings.filter((f) => !f.fixed).map((f) => f.check)).toEqual(
          ["foreign_key_check"],
        );
        expect(exitOf(fx)).toBe(60);
        expect(
          yield* rawSql(
            "select count(*) as n from ticket_bodies where ticket_id = 'LPF1-2'",
          ),
        ).toEqual([{ n: 1 }]);
        expect(
          yield* rawSql("select next_number from boards where id = 'LPF1'"),
        ).toEqual([{ next_number: 4 }]);
        expect(
          (yield* rawSql<{ l: number }>(
            "select length(rank) as l from tickets where id = 'LPF1-3'",
          ))[0]?.l,
        ).toBeLessThanOrEqual(32);
        const r = yield* doctor.run({ fix: false });
        expect(exitOf(r)).toBe(60);
        expect(r.findings.map((f) => f.check)).toEqual(["foreign_key_check"]);
        for (const f of r.findings) expect(f.board_id ?? f.board).toBeDefined();
      }),
    ));

  test("TC-DOC-009 Doctor never deletes tickets or rows", async () => {
    const tables = [
      "boards",
      "tickets",
      "ticket_bodies",
      "tags",
      "links",
      "claims",
      "claim_log",
    ];
    const fixtures = [
      {
        name: "missing body",
        setup: () =>
          rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'"),
        deltas: { ticket_bodies: 1 } as Record<string, number>,
      },
      {
        name: "low counter",
        setup: () =>
          rawSql("update boards set next_number = 2 where id = 'LPF1'"),
        deltas: {} as Record<string, number>,
      },
      {
        name: "long rank",
        setup: () =>
          rawSql(`update tickets set rank = '${rank(40)}' where id = 'LPF1-2'`),
        deltas: {} as Record<string, number>,
      },
      {
        name: "dangling row",
        setup: () =>
          rawFkOff(
            "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
          ),
        deltas: {} as Record<string, number>,
      },
      {
        name: "board counter below highest number",
        setup: () =>
          rawSql(
            "update board_id_counters set last_number = 0 where prefix = 'LPF'",
          ),
        deltas: {} as Record<string, number>,
      },
    ];
    for (const f of fixtures) {
      await withCore(
        Effect.gen(function* () {
          const doctor = yield* Doctor;
          yield* seedF2();
          yield* f.setup();
          const before: Record<string, number> = {};
          for (const t of tables) before[t] = yield* countRows(t);
          yield* doctor.run({ fix: true });
          for (const t of tables) {
            const delta = f.deltas[t] ?? 0;
            expect([f.name, t, yield* countRows(t)]).toEqual([
              f.name,
              t,
              (before[t] ?? 0) + delta,
            ]);
          }
        }),
      );
    }
  });

  test("TC-DOC-010 Doctor with nothing fixable, with fix", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        yield* seedF2();
        yield* rawFkOff(
          "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
        );
        yield* doctor.run({ fix: true });
        const r = yield* doctor.run({ fix: false });
        expect(exitOf(r)).toBe(60);
        expect(r.findings.map((f) => f.check)).toContain("foreign_key_check");
      }),
    ));

  test("TC-DOC-011 A failed fix changes nothing", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        yield* seedF2();
        yield* rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'");
        yield* rawSql(
          `update tickets set rank = '${rank(33)}' where id = 'LPF1-3'`,
        );
        const before = yield* snapshot();
        yield* expectFault(doctor.run({ fix: true }));
        expect(yield* snapshot()).toEqual(before);
        expect((yield* doctor.run({ fix: false })).findings.length).toBe(2);
      }),
      { fault: "doctor.fix.after-first-repair" },
    ));

  test("TC-DOC-012 Doctor leaves claims, log and archived tickets alone", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        const tickets = yield* Tickets;
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        yield* tickets.archive({ id: "LPF1-1" });
        yield* rawSql("delete from ticket_bodies where ticket_id = 'LPF1-3'");
        const before = yield* snapshot(["claims", "claim_log", "tickets"]);
        yield* doctor.run({ fix: true });
        expect(yield* snapshot(["claims", "claim_log", "tickets"])).toEqual(
          before,
        );
        expect(
          yield* rawSql(
            "select body from ticket_bodies where ticket_id = 'LPF1-3'",
          ),
        ).toEqual([{ body: "" }]);
      }),
    ));

  test("TC-DOC-013 Doctor on a corrupt file", async () => {
    // OQ-48: the core is opened as a layer over a store file of random bytes.
    // The refusal may come from opening the core or from doctor. The core is
    // built directly rather than through withCore: withCore's own SqliteLive
    // test connection fails on the corrupt file before the product code runs.
    const kb = tmpKbHome();
    mkdirSync(kb.home, { recursive: true });
    writeFileSync(kb.file, randomBytes(8192));
    const before = readFileSync(kb.file);
    let after: Buffer | undefined;
    // biome-ignore lint/suspicious/noExplicitAny: CoreLive is typed loosely until merge
    const layer = (CoreLive as any).pipe(
      Layer.provide(BunServices.layer),
    ) as Layer.Layer<never, never, never>;
    try {
      await Effect.runPromise(
        expectError(
          Effect.gen(function* () {
            const doctor = yield* Doctor;
            return yield* doctor.run({ fix: true });
          }).pipe(Effect.provide(layer)) as Effect.Effect<
            unknown,
            unknown,
            never
          >,
          "db_corrupt",
          { exit: 33 },
        ) as Effect.Effect<unknown, unknown, never>,
      );
    } finally {
      after = readFileSync(kb.file);
      kb.restore();
    }
    expect(after?.equals(before)).toBe(true);
  });

  test("TC-DOC-014 Board ID counter below the highest board number", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        const boards = yield* Boards;
        yield* seedF3();
        const b2 = yield* boards.create({ name: "Local Pizza Finder" });
        expect(b2.board_id).toBe("LPF2");
        yield* rawSql(
          "update board_id_counters set last_number = 1 where prefix = 'LPF'",
        );
        const r1 = yield* doctor.run({ fix: false });
        expect(exitOf(r1)).toBe(60);
        expect(JSON.stringify(r1.findings)).toContain("LPF");
        yield* doctor.run({ fix: true });
        const [c] = yield* rawSql<{ last_number: number }>(
          "select last_number from board_id_counters where prefix = 'LPF'",
        );
        expect(c?.last_number).toBe(2);
        expect(exitOf(yield* doctor.run({ fix: false }))).toBe(0);
        const b3 = yield* boards.create({ name: "Lost Pets Finder" });
        expect(b3.board_id).toBe("LPF3");
      }),
    ));

  test("TC-DOC-015 Board ID counter missing", () =>
    withCore(
      Effect.gen(function* () {
        const doctor = yield* Doctor;
        const boards = yield* Boards;
        yield* seedF3();
        yield* rawSql("delete from board_id_counters where prefix = 'LPF'");
        const r = yield* doctor.run({ fix: false });
        expect(exitOf(r)).toBe(60);
        expect(JSON.stringify(r.findings)).toContain("LPF");
        yield* doctor.run({ fix: true });
        const [c] = yield* rawSql<{ last_number: number }>(
          "select last_number from board_id_counters where prefix = 'LPF'",
        );
        expect(c?.last_number).toBe(1);
        expect(exitOf(yield* doctor.run({ fix: false }))).toBe(0);
        const b = yield* boards.create({ name: "Local Pizza Finder" });
        expect(b.board_id).toBe("LPF2");
      }),
    ));

  test.each([
    ["counter 2", null, 2],
    ["counter 5", 5, 5],
  ] as const)(
    "TC-DOC-016 A counter above the highest number is not a finding (%s)",
    (_n, raw, want) =>
      withCore(
        Effect.gen(function* () {
          const doctor = yield* Doctor;
          const boards = yield* Boards;
          yield* seedF1();
          yield* boards.delete({ board: "LPF1" });
          const b2 = yield* boards.create({ name: "Local Pizza Finder" });
          expect(b2.board_id).toBe("LPF2");
          if (raw !== null)
            yield* rawSql(
              `update board_id_counters set last_number = ${raw} where prefix = 'LPF'`,
            );
          const r = yield* doctor.run({ fix: false });
          expect(r.findings).toEqual([]);
          expect(exitOf(r)).toBe(0);
          const after = yield* doctor.run({ fix: true });
          expect(after.findings).toEqual([]);
          expect(exitOf(after)).toBe(0);
          const [c] = yield* rawSql<{ last_number: number }>(
            "select last_number from board_id_counters where prefix = 'LPF'",
          );
          expect(c?.last_number).toBe(want);
        }),
      ),
  );
});
