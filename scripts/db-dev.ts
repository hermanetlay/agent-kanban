// Builds the dev database that reylo reads its schema from: deletes .dev/kb.sqlite
// and applies every migration in order with SqliteMigrator. Run: bun run db:dev
import { Database } from "bun:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { CURRENT, migrate } from "../src/core/migrations.ts";
import { storedVersion } from "../src/core/schema-version.ts";
import { SqliteLive } from "../src/core/sqlite.ts";
import { sqliteLibPath } from "./sqlite-lib.ts";

export const rebuildDevDb = async (root: string): Promise<void> => {
  const dir = join(root, ".dev");
  const file = join(dir, "kb.sqlite");
  mkdirSync(dir, { recursive: true });
  for (const suffix of ["", "-wal", "-shm"])
    rmSync(file + suffix, { force: true });

  const program = Effect.gen(function* () {
    const applied = yield* migrate;
    const version = yield* storedVersion;
    console.log(
      `applied ${applied.length} migration(s), user_version ${version}, CURRENT ${CURRENT}`,
    );
  });

  await Effect.runPromise(program.pipe(Effect.provide(SqliteLive(file))));
};

if (import.meta.main) {
  if (process.platform === "darwin")
    Database.setCustomSQLite(process.env.KB_SQLITE_LIB ?? sqliteLibPath());
  await rebuildDevDb(resolve(import.meta.dir, ".."));
}
