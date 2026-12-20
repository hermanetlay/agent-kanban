import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Backup, Restore, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  dbSnapshot,
  expectError,
  expectFault,
  Handle,
  rawFkOff,
  rawSql,
  seedF2,
  snapshot,
  withCore,
} from "../support/index.ts";
import { runningAsRoot, tmpDirTracked } from "../support/tmp.ts";

const tmp = () => tmpDirTracked("kb-rst-");
const sha = (f: string) =>
  createHash("sha256").update(readFileSync(f)).digest("hex");

describe("restore", () => {
  test("TC-BAK-010 restore, normal case", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        const tickets = yield* Tickets;
        const backup = yield* Backup;
        const restore = yield* Restore;
        const to = tmp();
        const b1 = yield* backup.create({ to });
        const atB1 = yield* snapshot();
        yield* tickets.create({ board: "LPF1", title: "new" });
        yield* TestClock.adjust("1 minute");
        const mutated = yield* snapshot();
        const result = yield* restore.run({ file: b1, force: true });
        expect(yield* snapshot()).toEqual(atB1);
        const backupsDir = join(dirname((yield* Handle).kb.home), "kb-backups");
        const safety = readdirSync(backupsDir).filter((f) =>
          f.startsWith("kb-before-restore-"),
        );
        expect(safety).toHaveLength(1);
        expect(result.preRestoreBackup).toBe(
          join(backupsDir, safety[0] as string),
        );
        expect(dirname(result.preRestoreBackup)).toBe(backupsDir);
        // A second restore in the same second would collide with the first
        // pre-restore copy (OQ-33), so move the test clock on.
        yield* TestClock.adjust("1 minute");
        yield* restore.run({ file: result.preRestoreBackup, force: true });
        expect(yield* snapshot()).toEqual(mutated);
      }),
    ));

  test("TC-BAK-011 restore refuses bad files, changing nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const restore = yield* Restore;
        const dir = tmp();
        const text = join(dir, "text.sqlite");
        writeFileSync(text, "not a database at all");
        const corrupt = join(dir, "corrupt.sqlite");
        const good = yield* backup.create({ to: tmp() });
        const bytes = readFileSync(good);
        for (let i = 4096; i < bytes.length && i < 8192; i++) bytes[i] = 0xff;
        writeFileSync(corrupt, bytes);
        const v2 = join(dir, "v2.sqlite");
        writeFileSync(v2, readFileSync(good));
        const db = new Database(v2);
        db.run("PRAGMA user_version = 999");
        db.close();

        const before = yield* dbSnapshot();
        yield* expectError(
          restore.run({ file: text, force: true }),
          "restore_failed",
          51,
        );
        expect(yield* dbSnapshot()).toEqual(before);
        yield* expectError(
          restore.run({ file: corrupt, force: true }),
          "restore_failed",
          51,
        );
        expect(yield* dbSnapshot()).toEqual(before);
        yield* expectError(
          restore.run({ file: v2, force: true }),
          "schema_too_new",
          31,
        );
        expect(yield* dbSnapshot()).toEqual(before);
      }),
    ));

  test.todo("TC-BAK-012 restore from a lower schema version (needs migrate)");

  test("TC-BAK-013 restore prints doctor warnings", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const restore = yield* Restore;
        yield* rawSql("DELETE FROM ticket_bodies WHERE ticket_id = 'LPF1-1'");
        const b = yield* backup.create({ to: tmp() });
        const hash = sha(b);
        const result = yield* restore.run({ file: b, force: true });
        expect(JSON.stringify(result.warnings)).toContain("LPF1-1");
        expect(sha(b)).toBe(hash);
      }),
    ));

  test.skipIf(runningAsRoot)(
    "TC-BAK-015 a failed pre-restore backup stops the restore",
    () =>
      withCore(
        Effect.gen(function* () {
          yield* seedF2();
          const tickets = yield* Tickets;
          const backup = yield* Backup;
          const restore = yield* Restore;
          const src = yield* backup.create({ to: tmp() });
          yield* tickets.create({ board: "LPF1", title: "after" });
          const folder = tmp();
          chmodSync(folder, 0o555);
          const before = yield* dbSnapshot();
          try {
            yield* expectError(
              restore.run({ file: src, force: true, backupsDir: folder }),
              "restore_failed",
              51,
            );
          } finally {
            chmodSync(folder, 0o755);
          }
          expect(yield* dbSnapshot()).toEqual(before);
        }),
      ),
  );

  test("TC-BAK-016 restore is all or nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const backup = yield* Backup;
        const restore = yield* Restore;
        const b1 = yield* backup.create({ to: tmp() });
        yield* tickets.create({ board: "LPF1", title: "changed since" });
        const before = yield* dbSnapshot();
        yield* expectFault(restore.run({ file: b1, force: true }));
        expect(yield* dbSnapshot()).toEqual(before);
      }),
      { fault: "restore.after-drop" },
    ));

  test("TC-BAK-018 after the restore: foreign key check and user_version", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const restore = yield* Restore;
        yield* rawFkOff(
          "INSERT INTO tags (board_id, ticket_id, tag) VALUES ('LPF1', 'LPF1-999', 'ghost')",
        );
        const b = yield* backup.create({ to: tmp() });
        const bv = new Database(b, { readonly: true });
        const backupVersion = (
          bv.query("PRAGMA user_version").get() as { user_version: number }
        ).user_version;
        bv.close();
        const result = yield* restore.run({ file: b, force: true });
        expect(
          result.warnings.filter((w: { code?: string }) =>
            JSON.stringify(w).includes("dangling"),
          ),
        ).toHaveLength(1);
        const uv = yield* rawSql("PRAGMA user_version");
        expect(uv[0]?.user_version).toBe(backupVersion);
        const fk = yield* rawSql("PRAGMA foreign_keys");
        expect(fk[0]?.foreign_keys).toBe(1);
      }),
    ));

  test("TC-BAK-019 claims come back as they were", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* claimAs("LPF1-2", "agent-a");
        const tickets = yield* Tickets;
        const backup = yield* Backup;
        const restore = yield* Restore;
        const claimedAt = (yield* tickets.get({ id: "LPF1-2" })).claim
          ?.claimed_at;
        const b = yield* backup.create({ to: tmp() });
        yield* TestClock.adjust("2 hours");
        yield* restore.run({ file: b, force: true });
        const t = yield* tickets.get({ id: "LPF1-2" });
        expect(t.claim?.claimed_at).toBe(claimedAt);
        expect(t.claim?.stale).toBe(true);
      }),
    ));
});
