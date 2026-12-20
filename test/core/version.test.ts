import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const sup = () => load("../support/index.ts");

const setVersion = async (v: number) =>
  (await sup()).rawSql(`PRAGMA user_version = ${v}`);

describe("schema version check", () => {
  test("TC-VER-001 An equal version proceeds", async () => {
    const { withCore, seedF1 } = await sup();
    await withCore(async (core: any) => {
      await seedF1();
      await core.db.read(core.client.listBoards({}));
      await core.db.write(core.client.createBoard({ name: "Another One" }));
    });
  });

  test.each([
    [0, "schema_outdated", 30, /kb migrate/],
    [2, "schema_too_new", 31, /update/i],
  ])(
    "TC-VER-002/003 user_version %i fails every operation with %s",
    async (version, code, exit, hint) => {
      const { withCore, seedF2, dbSnapshot, expectError } = await sup();
      const client = await load("../../src/client/index.ts");
      const inputs = await load("../contract/inputs.ts");
      await withCore(async (core: any) => {
        await seedF2();
        await setVersion(version);
        const before = await dbSnapshot();
        for (const op of client.operations) {
          if (["schemaStatus", "migrate"].includes(op.name)) continue;
          const err = await expectError(
            core.client[op.name](inputs.valid[op.name]),
            code,
            exit,
          );
          expect(err.stored).toBe(version);
          expect(err.expected).toBe(1);
          expect(String(err.message)).toMatch(hint);
        }
        expect(await dbSnapshot()).toEqual(before);
      });
    },
  );

  test.each([0, 2])(
    "TC-VER-004 kb --version and kb migrate run regardless (user_version %i)",
    async (version) => {
      const { withCore, seedF2, dbSnapshot, runCli, Handle, rawSql } =
        await sup();
      const { versionLine } = await load("../../src/version.ts");
      const { Effect } = await load("effect");
      await withCore(
        Effect.gen(function* () {
          const h = yield* Handle;
          yield* seedF2();
          yield* rawSql(`PRAGMA user_version = ${version}`);
          const before = yield* dbSnapshot();
          const line = versionLine();
          expect(typeof line).toBe("string");
          expect(line).toMatch(/^kb \S+/);
          // schemaStatus is a version-exempt operation and must run against this seeded store.
          // Keep the PRAGMA read as a setup check on this store's version.
          const [row] = (yield* rawSql("PRAGMA user_version")) as Array<{
            user_version: number;
          }>;
          expect((row as any)?.user_version).toBe(version);
          const status = yield* Effect.promise(async () => {
            const mod = await load("../../src/client/index.ts");
            return mod.schemaStatus();
          });
          expect(status.stored).toBe(version);
          expect(status.expected).toBe(1);
          expect(typeof status.state).toBe("string");
          // errors.md section 2: kb migrate is reserved, fails not_available (exit 9)
          // Pass the seeded store's home so migrate runs against this store, not a fresh one.
          const migrateRes = yield* Effect.promise(() =>
            runCli(["migrate"], { home: h.kb }),
          );
          expect(migrateRes.exit).toBe(9);
          expect(yield* dbSnapshot()).toEqual(before);
        }),
      );
    },
  );

  test("TC-VER-006 The check is one pragma per request", async () => {
    const { withCore, seedF2, recordStatements } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      for (const run of [
        () => core.client.listBoards({}),
        () => core.client.createBoard({ name: "Written Board" }),
      ]) {
        const rec = recordStatements();
        await run();
        const stmts: string[] = rec.statements();
        expect(stmts[0]).toMatch(/^PRAGMA user_version/i);
        expect(stmts.filter((s) => /PRAGMA user_version/i.test(s)).length).toBe(
          1,
        );
      }
    });
  });

  test("TC-VER-007 The check runs before everything", async () => {
    const { tmpKbHome, expectError } = await sup();
    const { Database } = await load("bun:sqlite");
    const home = await tmpKbHome();
    const file = join(home.data, "kb.sqlite");
    mkdirSync(home.data, { recursive: true });
    const db = new Database(file, { create: true });
    db.run("PRAGMA user_version = 0");
    db.close();
    const listing = readdirSync(home.data).sort();
    const { openCore } = await sup();
    const core = await openCore(home);
    await expectError(
      core.boards.create({ name: "New Board" }),
      "schema_outdated",
      30,
    );
    const check = new Database(file, { readonly: true });
    const tables = check
      .query("select name from sqlite_master where name = 'boards'")
      .all();
    check.close();
    expect(tables).toEqual([]);
    expect(readdirSync(home.data).sort()).toEqual(listing);
  });

  test("TC-VER-009 A corrupt file is db_corrupt", async () => {
    const { tmpKbHome, openCore, expectError } = await sup();
    const home = await tmpKbHome();
    mkdirSync(home.data, { recursive: true });
    writeFileSync(join(home.data, "kb.sqlite"), randomBytes(8192));
    const core = await openCore(home);
    await expectError(core.boards.list(), "db_corrupt", 33);
  });
});
