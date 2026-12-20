import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const sup = () => load("../support/index.ts");

const run = (core: any, fix: boolean) => core.doctor.run({ fix });
const exitOf = (r: { findings: unknown[] }) => (r.findings.length ? 60 : 0);
const rank = (n: number) => "a".repeat(n);

describe("doctor", () => {
  test.each([0, 2])(
    "TC-VER-010 doctor is also behind the check (user_version %i)",
    async (v) => {
      const { withCore, seedF2, rawSql, snapshot, expectError } = await sup();
      await withCore(async (core: any) => {
        await seedF2();
        await rawSql(`PRAGMA user_version = ${v}`);
        const before = await snapshot();
        await expectError(
          run(core, true),
          v === 0 ? "schema_outdated" : "schema_too_new",
          v === 0 ? 30 : 31,
        );
        expect(await snapshot()).toEqual(before);
      });
    },
  );

  test("TC-DOC-001 A clean store has no findings", async () => {
    const { withCore, seedF3 } = await sup();
    await withCore(async (core: any) => {
      await seedF3();
      for (const fix of [false, true]) {
        const r = await run(core, fix);
        expect(r.findings).toEqual([]);
        expect(exitOf(r)).toBe(0);
      }
    });
  });

  test("TC-DOC-002 integrity_check problem", async () => {
    const { withCore, seedF2, corruptPage, copyStore } = await sup();
    const file = await copyStore(seedF2);
    await corruptPage(file);
    for (const fix of [false, true]) {
      await withCore(
        async (core: any) => {
          const r = await run(core, fix);
          expect(r.findings.map((f: any) => f.check)).toContain(
            "integrity_check",
          );
          expect(JSON.stringify(r.findings)).toMatch(/backup/i);
          expect(exitOf(r)).toBe(60);
        },
        { file },
      );
    }
  });

  test("TC-DOC-003 A row pointing at nothing", async () => {
    const { withCore, seedF2, rawFkOff, rawSql } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      await rawFkOff(
        "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
      );
      const count = async () =>
        (await rawSql("select count(*) as n from tags"))[0].n;
      const before = await count();
      for (const fix of [false, true]) {
        const r = await run(core, fix);
        expect(r.findings.map((f: any) => f.check)).toContain(
          "foreign_key_check",
        );
      }
      expect(await count()).toBe(before);
    });
  });

  test("TC-DOC-004 A ticket with no body row", async () => {
    const { withCore, seedF2, rawSql } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      await rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'");
      expect(exitOf(await run(core, false))).toBe(60);
      await run(core, true);
      const rows = await rawSql(
        "select body from ticket_bodies where ticket_id = 'LPF1-2'",
      );
      expect(rows).toEqual([{ body: "" }]);
      expect(exitOf(await run(core, false))).toBe(0);
    });
  });

  test("TC-DOC-005 next_number behind the highest number", async () => {
    const { withCore, seedF2, rawSql } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      await rawSql("update boards set next_number = 2 where id = 'LPF1'");
      const r = await run(core, true);
      expect(r.findings.length).toBeGreaterThan(0);
      const [b] = await rawSql(
        "select next_number from boards where id = 'LPF1'",
      );
      expect(b.next_number).toBe(5);
      const t = await core.tickets.create({ board: "LPF1", title: "new" });
      expect(t.id).toBe("LPF1-5");
    });
  });

  test("TC-DOC-006 A long rank", async () => {
    const { withCore, seedF2, rawSql } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      const others = await rawSql(
        "select id, rank from tickets where id in ('LPF1-1','LPF1-4') order by id",
      );
      await rawSql(
        `update tickets set rank = '${rank(33)}a' where id = 'LPF1-2'`,
      );
      await rawSql(
        `update tickets set rank = '${rank(33)}b' where id = 'LPF1-3'`,
      );
      const r = await run(core, true);
      expect(r.findings.length).toBeGreaterThan(0);
      const todo = await rawSql(
        "select id, rank from tickets where column_id = 'todo' order by rank",
      );
      expect(todo.map((t: any) => t.id)).toEqual(["LPF1-2", "LPF1-3"]);
      for (const t of todo) expect(t.rank.length).toBeLessThanOrEqual(32);
      expect(
        await rawSql(
          "select id, rank from tickets where id in ('LPF1-1','LPF1-4') order by id",
        ),
      ).toEqual(others);
    });
  });

  test.each([
    [32, 0],
    [33, 1],
  ])(
    "TC-DOC-007 The rank length boundary (%i chars -> %i findings)",
    async (len, n) => {
      const { withCore, seedF2, rawSql } = await sup();
      await withCore(async (core: any) => {
        await seedF2();
        await rawSql(
          `update tickets set rank = '${rank(len)}' where id = 'LPF1-2'`,
        );
        const r = await run(core, false);
        expect(r.findings.length).toBe(n);
      });
    },
  );

  test("TC-DOC-008 Several findings", async () => {
    const { withCore, seedF3, rawSql, rawFkOff } = await sup();
    await withCore(async (core: any) => {
      await seedF3();
      await rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'");
      await rawSql("update boards set next_number = 2 where id = 'LPF1'");
      await rawSql(
        `update tickets set rank = '${rank(40)}' where id = 'LPF1-3'`,
      );
      await rawFkOff(
        "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
      );
      const r = await run(core, true);
      expect(
        await rawSql(
          "select count(*) as n from ticket_bodies where ticket_id = 'LPF1-2'",
        ),
      ).toEqual([{ n: 1 }]);
      expect(
        await rawSql("select next_number from boards where id = 'LPF1'"),
      ).toEqual([{ next_number: 4 }]);
      expect(
        (
          await rawSql(
            "select length(rank) as l from tickets where id = 'LPF1-3'",
          )
        )[0].l,
      ).toBeLessThanOrEqual(32);
      expect(exitOf(r)).toBe(60);
      expect(r.findings.map((f: any) => f.check)).toEqual([
        "foreign_key_check",
      ]);
      for (const f of r.findings) expect(f.board_id ?? f.board).toBeDefined();
    });
  });

  test("TC-DOC-009 Doctor never deletes tickets or rows", async () => {
    const { withCore, seedF2, rawSql, rawFkOff } = await sup();
    const tables = [
      "boards",
      "tickets",
      "ticket_bodies",
      "tags",
      "links",
      "claims",
      "claim_log",
    ];
    const fixtures: Array<{
      name: string;
      setup: (core: any) => Promise<void>;
      deltas: Record<string, number>;
    }> = [
      {
        name: "missing body",
        setup: async () => {
          await rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'");
        },
        deltas: { ticket_bodies: 1 },
      },
      {
        name: "low counter",
        setup: async () => {
          await rawSql("update boards set next_number = 2 where id = 'LPF1'");
        },
        deltas: {},
      },
      {
        name: "long rank",
        setup: async () => {
          await rawSql(
            `update tickets set rank = '${rank(40)}' where id = 'LPF1-2'`,
          );
        },
        deltas: {},
      },
      {
        name: "dangling row",
        setup: async () => {
          await rawFkOff(
            "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
          );
        },
        deltas: {},
      },
      {
        name: "board counter below highest number",
        setup: async () => {
          await rawSql(
            "update board_id_counters set last_number = 0 where prefix = 'LPF'",
          );
        },
        deltas: {},
      },
    ];
    for (const f of fixtures) {
      await withCore(async (core: any) => {
        await seedF2();
        await f.setup(core);
        const count = async (t: string) =>
          (await rawSql(`select count(*) as n from ${t}`))[0].n;
        const before: Record<string, number> = {};
        for (const t of tables) before[t] = await count(t);
        await run(core, true);
        for (const t of tables) {
          const delta = f.deltas[t] ?? 0;
          expect([f.name, t, await count(t)]).toEqual([
            f.name,
            t,
            (before[t] ?? 0) + delta,
          ]);
        }
      });
    }
  });

  test("TC-DOC-010 Doctor with nothing fixable, with fix", async () => {
    const { withCore, seedF2, rawFkOff } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      await rawFkOff(
        "insert into tags (board_id, ticket_id, tag) values ('LPF1','LPF1-99','x')",
      );
      expect(exitOf(await run(core, true))).toBe(60);
    });
  });

  test("TC-DOC-011 A failed fix changes nothing", async () => {
    const { withCore, seedF2, rawSql, snapshot, expectFault } = await sup();
    const { Effect } = await load("effect");
    const { Doctor } = await load("../../src/core/index.ts");
    await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* rawSql("delete from ticket_bodies where ticket_id = 'LPF1-2'");
        yield* rawSql(
          `update tickets set rank = '${rank(33)}' where id = 'LPF1-3'`,
        );
        const before = yield* snapshot();
        const doctor = yield* Doctor;
        yield* expectFault(doctor.run({ fix: true }));
        expect(yield* snapshot()).toEqual(before);
        expect((yield* doctor.run({ fix: false })).findings.length).toBe(2);
      }),
      { fault: "doctor.fix.after-first-repair" },
    );
  });

  test("TC-DOC-012 Doctor leaves claims, log and archived tickets alone", async () => {
    const { withCore, seedF2, claimAs, rawSql, snapshot } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      await claimAs("LPF1-2", "agent-a");
      await core.tickets.archive({ id: "LPF1-1" });
      await rawSql("delete from ticket_bodies where ticket_id = 'LPF1-3'");
      const before = await snapshot(["claims", "claim_log", "tickets"]);
      await run(core, true);
      expect(await snapshot(["claims", "claim_log", "tickets"])).toEqual(
        before,
      );
    });
  });

  test("TC-DOC-013 Doctor on a corrupt file", async () => {
    const { tmpKbHome, openCore, expectError } = await sup();
    const { mkdirSync, writeFileSync, readFileSync } = await load("node:fs");
    const { randomBytes } = await load("node:crypto");
    const { join } = await load("node:path");
    const home = await tmpKbHome();
    try {
      mkdirSync(home.home, { recursive: true });
      const file = join(home.home, "kb.sqlite");
      writeFileSync(file, randomBytes(8192));
      const before = readFileSync(file);
      const core = await openCore(home);
      await expectError(core.doctor.run({ fix: true }), "db_corrupt", 33);
      expect(readFileSync(file).equals(before)).toBe(true);
    } finally {
      home.restore();
    }
  });

  const counterCases = async () => {
    const s = await sup();
    return s;
  };

  test("TC-DOC-014 Board ID counter below the highest board number", async () => {
    const { withCore, seedF3, rawSql } = await counterCases();
    await withCore(async (core: any) => {
      await seedF3();
      await core.boards.create({ name: "LPF Two" }); // LPF2
      await rawSql(
        "update board_id_counters set last_number = 1 where prefix = 'LPF'",
      );
      const r1 = await run(core, false);
      expect(exitOf(r1)).toBe(60);
      expect(JSON.stringify(r1.findings)).toContain("LPF");
      await run(core, true);
      const [c] = await rawSql(
        "select last_number from board_id_counters where prefix = 'LPF'",
      );
      expect(c.last_number).toBe(2);
      expect(exitOf(await run(core, false))).toBe(0);
      const b = await core.boards.create({ name: "LPF Three" });
      expect(b.id).toBe("LPF3");
    });
  });

  test("TC-DOC-015 Board ID counter missing", async () => {
    const { withCore, seedF3, rawSql } = await counterCases();
    await withCore(async (core: any) => {
      await seedF3();
      await rawSql("delete from board_id_counters where prefix = 'LPF'");
      expect(exitOf(await run(core, false))).toBe(60);
      await run(core, true);
      const [c] = await rawSql(
        "select last_number from board_id_counters where prefix = 'LPF'",
      );
      expect(c.last_number).toBe(1);
      const b = await core.boards.create({ name: "LPF Again" });
      expect(b.id).toBe("LPF2");
    });
  });

  test.each([
    ["counter 2", null, 2],
    ["counter 5", 5, 5],
  ])(
    "TC-DOC-016 A counter above the highest number is not a finding (%s)",
    async (_n, raw, want) => {
      const { withCore, seedF3, rawSql } = await counterCases();
      await withCore(async (core: any) => {
        await seedF3();
        const b2 = await core.boards.create({ name: "LPF Second" }); // LPF2
        await core.boards.delete({ board: "LPF1", yes: true });
        expect(b2.id).toBe("LPF2");
        if (raw !== null)
          await rawSql(
            `update board_id_counters set last_number = ${raw} where prefix = 'LPF'`,
          );
        const r = await run(core, false);
        expect(r.findings).toEqual([]);
        await run(core, true);
        const [c] = await rawSql(
          "select last_number from board_id_counters where prefix = 'LPF'",
        );
        expect(c.last_number).toBe(want);
      });
    },
  );
});
