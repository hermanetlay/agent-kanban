import { describe, expect, test } from "bun:test";
import { chmodSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Backup } from "../../src/core/index.ts";
import { expectError, seedF2, withCore } from "../support/index.ts";
import { runningAsRoot, tmpDirTracked } from "../support/tmp.ts";

const folder = () => {
  const to = tmpDirTracked("kb-prune-");
  for (let i = 1; i <= 5; i++)
    writeFileSync(join(to, `kb-backup-2026-01-0${i}T00-00-00.sqlite`), `b${i}`);
  writeFileSync(join(to, "kb-before-restore-2026-01-01T00-00-00.sqlite"), "r");
  writeFileSync(join(to, "notes.txt"), "mine");
  return to;
};
const backups = (to: string) =>
  readdirSync(to).filter((f) => f.startsWith("kb-backup-"));

describe("prune", () => {
  test.skipIf(runningAsRoot)("TC-BAK-008 pruning is opt-in", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const backup = yield* Backup;
        const to = folder();
        yield* backup.create({ to });
        expect(backups(to)).toHaveLength(6); // nothing deleted by default

        yield* TestClock.adjust("1 minute");
        yield* backup.create({ to, keep: 3 });
        expect(backups(to)).toHaveLength(3);
        expect(readdirSync(to)).toContain("notes.txt");
        expect(readdirSync(to)).toContain(
          "kb-before-restore-2026-01-01T00-00-00.sqlite",
        );

        // A failing backup deletes nothing.
        chmodSync(to, 0o555);
        try {
          yield* TestClock.adjust("1 minute");
          yield* expectError(
            backup.create({ to, keep: 1 }),
            "backup_failed",
            50,
          );
        } finally {
          chmodSync(to, 0o755);
        }
        expect(backups(to)).toHaveLength(3);

        // --keep 0 and negative: invalid_input, nothing deleted.
        for (const keep of [0, -1])
          yield* expectError(backup.create({ to, keep }), "invalid_input", 2);
        expect(backups(to)).toHaveLength(3);
      }),
    ),
  );
});
