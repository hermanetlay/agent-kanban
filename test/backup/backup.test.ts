import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { Backup } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  Handle,
  runCli,
  seedF2,
  storeDir,
  withCore,
  withExpectedVersion,
} from "../support/index.ts";
import { runningAsRoot, tmpDirTracked } from "../support/tmp.ts";

const tmp = () => tmpDirTracked("kb-bak-");
const counts = (file: string) => {
  const db = new Database(file, { readonly: true });
  const out: Record<string, number> = {};
  const tables = db
    .query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];
  for (const { name } of tables)
    out[name] = (
      db.query(`SELECT count(*) AS n FROM "${name}"`).get() as { n: number }
    ).n;
  db.close();
  return out;
};

describe("backup", () => {
  test("TC-BAK-001 default destination and name", async () => {
    await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const kb = (yield* Handle).kb;
        const path = (yield* backup.create({})) as string;
        const backupsDir = join(dirname(kb.home), "kb-backups");
        expect(path).toMatch(/kb-backup-.+\.sqlite$/);
        expect(existsSync(path)).toBe(true);
        expect(dirname(path)).toBe(backupsDir);
        expect(path.startsWith(kb.home)).toBe(false);
        expect(readdirSync(backupsDir)).toContain(
          path.slice(backupsDir.length + 1),
        );
      }),
    );

    await withCore(
      Effect.gen(function* () {
        const kb = (yield* Handle).kb;
        const env = { KB_HOME: undefined, XDG_DATA_HOME: undefined };
        const created = yield* Effect.promise(() =>
          runCli(["board", "create", "Learning Platform FE"], {
            home: kb,
            env,
          }),
        );
        expect(created.exit).toBe(0);
        const res = yield* Effect.promise(() =>
          runCli(["backup"], { home: kb, env }),
        );
        expect(res.exit).toBe(0);
        const userHome = join(dirname(kb.home), "home");
        const backupsDir = join(userHome, ".local", "share", "kb-backups");
        const matches = readdirSync(backupsDir).filter((f) =>
          /^kb-backup-.+\.sqlite$/.test(f),
        );
        expect(matches).toHaveLength(1);
        const path = join(backupsDir, matches[0] as string);
        expect(existsSync(path)).toBe(true);
        expect(dirname(path)).toBe(backupsDir);
        expect(path.startsWith(join(userHome, ".local", "share", "kb"))).toBe(
          false,
        );
        expect(res.stdout).toContain(path);
      }),
    );
  });

  test.skipIf(runningAsRoot)("TC-BAK-004 a failed backup leaves nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const to = tmp();
        chmodSync(to, 0o555);
        try {
          yield* expectError(backup.create({ to }), "backup_failed", 50);
        } finally {
          chmodSync(to, 0o755);
        }
        expect(readdirSync(to)).toEqual([]);
      }),
    ),
  );

  test("TC-BAK-005 an existing destination is never overwritten", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const to = tmp();
        const first = (yield* backup.create({ to })) as string;
        const before = readFileSync(first);
        // Same clock => same name. OQ-33: same-second collision is pinned as failure.
        yield* expectError(backup.create({ to }), "backup_failed", 50);
        expect(readFileSync(first).equals(before)).toBe(true);
        expect(readdirSync(to)).toHaveLength(1);
      }),
    ));

  test("TC-BAK-006 --to and a missing folder", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const to = tmp();
        const path = (yield* backup.create({ to })) as string;
        expect(path.startsWith(to)).toBe(true);
        yield* expectError(
          backup.create({ to: join(to, "missing", "deeper") }),
          "invalid_input",
          2,
        );
      }),
    ));

  test("TC-BAK-007 what is left out", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        const backup = yield* Backup;
        const dir = yield* storeDir();
        mkdirSync(join(dir, "migrations-backup"), { recursive: true });
        writeFileSync(join(dir, "kb-backup-old.sqlite"), "old");
        const to = tmp();
        const path = (yield* backup.create({ to })) as string;
        expect(readdirSync(to)).toEqual([path.split("/").pop() as string]);
        const copy = counts(path);
        expect(copy.tickets).toBeGreaterThan(0);
        expect(copy.claims).toBe(1);
        expect(existsSync(`${path}-wal`)).toBe(false);
      }),
    ));

  test("TC-BAK-009 the backup carries the store's user_version", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const path = (yield* backup.create({ to: tmp() })) as string;
        const db = new Database(path, { readonly: true });
        const v = (
          db.query("PRAGMA user_version").get() as { user_version: number }
        ).user_version;
        db.close();
        expect(v).toBeGreaterThanOrEqual(1);
        // A build that expects version 2 refuses it with schema_outdated.
        yield* expectError(
          withExpectedVersion(
            2,
            path,
            Effect.gen(function* () {
              const b = yield* Backup;
              return yield* b.create({ to: tmp() });
            }),
          ),
          "schema_outdated",
          30,
        );
      }),
    ));
});
