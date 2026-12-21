// The macOS executable carries the pinned SQLite. Builds dist/kb, then runs it with no
// KB_SQLITE_LIB, an empty KB_HOME and an empty KB_CACHE_DIR, and checks that it opens a
// database, that the library was extracted to the cache, that the extracted copy is the
// pinned version and is signed, and that a second run reuses it.
// macOS only (skips elsewhere). Run: bun run scripts/check-executable-sqlite.ts
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sqliteLibPath } from "./sqlite-lib.ts";

const root = resolve(import.meta.dir, "..");

const run = (cmd: string[], env: Record<string, string>) => {
  const clean = { ...process.env, ...env } as Record<
    string,
    string | undefined
  >;
  delete clean.KB_SQLITE_LIB;
  const p = Bun.spawnSync(cmd, { cwd: root, env: clean });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};

if (import.meta.main) {
  if (process.platform !== "darwin") {
    console.log("check-executable-sqlite skipped: macOS only");
    process.exit(0);
  }
  const problems: string[] = [];
  const build = run(["bun", "run", "build"], {});
  if (build.code !== 0) {
    console.error(build.out);
    process.exit(1);
  }
  const exe = join(root, "dist/kb");
  const home = mkdtempSync(join(tmpdir(), "kb-exe-home-"));
  const cache = mkdtempSync(join(tmpdir(), "kb-exe-cache-"));
  try {
    const env = { KB_HOME: home, KB_CACHE_DIR: cache };
    const created = run([exe, "board", "create", "Exe Check", "--json"], env);
    if (created.code !== 0)
      problems.push(
        `board create failed without KB_SQLITE_LIB: ${created.out}`,
      );

    const libs = readdirSync(cache).filter((f) => f.endsWith(".dylib"));
    if (libs.length !== 1) {
      problems.push(`expected one extracted library, found ${libs.length}`);
    } else {
      const lib = join(cache, libs[0] as string);
      const pinned = readFileSync(join(root, "sqlite.version"), "utf8").match(
        /^version=(.+)$/m,
      )?.[1];
      if (!libs[0]?.includes(`-${pinned}-`))
        problems.push(`extracted file name lacks the pinned version ${pinned}`);
      const sign = run(["codesign", "--verify", lib], {});
      if (sign.code !== 0)
        problems.push(`extracted library signature is invalid: ${sign.out}`);
      // The extracted copy is the library the build embedded, byte for byte.
      if (
        !readFileSync(lib).equals(readFileSync(sqliteLibPath())) ||
        pinned === undefined
      )
        problems.push(
          "extracted library differs from .dev/lib/libsqlite3.dylib",
        );
      Database.setCustomSQLite(lib);
      const v = (
        new Database(":memory:")
          .query("select sqlite_version() as v")
          .get() as {
          v: string;
        }
      ).v;
      if (v !== pinned)
        problems.push(`extracted library is ${v}, pinned is ${pinned}`);
    }

    const again = run([exe, "board", "list", "--json"], env);
    if (again.code !== 0) problems.push(`second run failed: ${again.out}`);
    if (readdirSync(cache).length !== libs.length)
      problems.push("second run wrote another file to the cache");

    const verify = run(["codesign", "--verify", exe], {});
    if (verify.code !== 0)
      problems.push(`dist/kb signature is invalid: ${verify.out}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(cache, { recursive: true, force: true });
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(`FAIL: ${p}`);
    process.exit(1);
  }
  console.log("executable carries and loads the pinned SQLite");
}
