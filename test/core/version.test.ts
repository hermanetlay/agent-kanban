// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { Effect } from "effect";

// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const sup = () => load("../support/index.ts");

const loadClient = async () => {
  const mod = await load("../../src/client/index.ts");
  if (!mod.KanbanClient) throw new Error("KanbanClient is not built yet");
  return mod.KanbanClient;
};

const operationNames = (operations: any): string[] =>
  Array.isArray(operations)
    ? operations.map((op: any) => (typeof op === "string" ? op : op.name))
    : Object.keys(operations ?? {});

describe("schema version check", () => {
  test("TC-VER-001 An equal version proceeds", async () => {
    const { withCore, seedF1 } = await sup();
    const KanbanClient = await loadClient();
    await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const client = (yield* KanbanClient) as any;
        yield* client.listBoards();
        yield* client.createBoard({ name: "Another One" });
      }).pipe(Effect.provide(KanbanClient.local)),
    );
  });

  test.each([
    [0, "schema_outdated", 30, /kb migrate/],
    [2, "schema_too_new", 31, /update/i],
  ])(
    "TC-VER-002/003 user_version %i fails every operation with %s",
    async (version, code, exit, hint) => {
      const { withCore, seedF2, rawSql, dbSnapshot, expectError } = await sup();
      const KanbanClient = await loadClient();
      const inputs = await load("../contract/inputs.ts");
      await withCore(
        Effect.gen(function* () {
          yield* seedF2();
          yield* rawSql(`PRAGMA user_version = ${version}`);
          const before = yield* dbSnapshot();
          const client = (yield* KanbanClient) as any;
          for (const name of operationNames(KanbanClient.operations)) {
            if (name === "schemaStatus" || name === "migrate") continue;
            const spec = inputs.valid[name];
            expect(spec).toBeDefined();
            const call = client[name];
            const eff = spec.input === undefined ? call() : call(spec.input);
            const err = yield* expectError(eff, code, exit);
            expect(err.stored).toBe(version);
            expect(err.expected).toBe(1);
            expect(String(err.message)).toMatch(hint);
          }
          expect(yield* dbSnapshot()).toEqual(before);
        }).pipe(Effect.provide(KanbanClient.local)),
      );
    },
  );

  test.each([0, 2])(
    "TC-VER-004 kb --version and kb migrate run regardless (user_version %i)",
    async (version) => {
      const { withCore, seedF2, dbSnapshot, runCli, Handle, rawSql } =
        await sup();
      const { versionLine } = await load("../../src/version.ts");
      const KanbanClient = await loadClient();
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
          expect(row?.user_version).toBe(version);
          const client = (yield* KanbanClient) as any;
          const status = yield* client.schemaStatus();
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
        }).pipe(Effect.provide(KanbanClient.local)),
      );
    },
  );

  test("TC-VER-006 The check is one pragma per request", async () => {
    const { withCore, seedF2, recordStatements } = await sup();
    const KanbanClient = await loadClient();
    await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const client = (yield* KanbanClient) as any;
        for (const run of [
          () => client.listBoards(),
          () => client.createBoard({ name: "Written Board" }),
        ]) {
          const rec = recordStatements();
          yield* run().pipe(Effect.provide(rec.layer));
          const stmts = [...rec.statements] as string[];
          expect(stmts.length).toBeGreaterThan(0);
          expect(stmts[0]).toMatch(/^PRAGMA user_version/i);
          expect(
            stmts.filter((s) => /PRAGMA user_version/i.test(s)).length,
          ).toBe(1);
        }
      }).pipe(Effect.provide(KanbanClient.local)),
    );
  });

  test("TC-VER-007 The check runs before everything", async () => {
    const { tmpKbHome, withCore, rawSql, expectError, Handle } = await sup();
    const { Database } = await load("bun:sqlite");
    const KanbanClient = await loadClient();
    const home = tmpKbHome();
    try {
      mkdirSync(home.home, { recursive: true });
      const db = new Database(home.file, { create: true });
      db.run("PRAGMA user_version = 0");
      // The table that marks a store of kb; without it the file is not ours.
      db.run("CREATE TABLE board_id_counters (x)");
      db.close();
      const listing = readdirSync(home.home).sort();
      await withCore(
        Effect.gen(function* () {
          const h = yield* Handle;
          const tablesBefore = yield* rawSql(
            "select name from sqlite_master where name = 'boards'",
          );
          expect(tablesBefore).toEqual([]);
          const client = (yield* KanbanClient) as any;
          yield* expectError(
            client.createBoard({ name: "New Board" }),
            "schema_outdated",
            30,
          );
          expect(
            yield* rawSql(
              "select name from sqlite_master where name = 'boards'",
            ),
          ).toEqual([]);
          // Only the store file and its WAL sidecars may exist; no migration files.
          for (const f of readdirSync(h.kb.home))
            expect(["kb.sqlite", "kb.sqlite-wal", "kb.sqlite-shm"]).toContain(
              f,
            );
        }).pipe(Effect.provide(KanbanClient.local)),
        { file: home.file },
      );
      expect(readdirSync(home.home).sort()).toEqual(listing);
    } finally {
      home.restore();
    }
  });

  test("TC-VER-009 A corrupt file is db_corrupt", async () => {
    const { tmpKbHome, withCore, expectError } = await sup();
    const KanbanClient = await loadClient();
    const home = tmpKbHome();
    try {
      mkdirSync(home.home, { recursive: true });
      writeFileSync(home.file, randomBytes(8192));
      await withCore(
        Effect.gen(function* () {
          const client = (yield* KanbanClient) as any;
          yield* expectError(client.listBoards(), "db_corrupt", 33);
        }).pipe(Effect.provide(KanbanClient.local)),
        { file: home.file },
      );
    } finally {
      home.restore();
    }
  });
});
