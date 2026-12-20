// TC-DATA-030: generated types are committed and stable.
// After db:dev: run reylo generate twice, hash src/queries/generated.ts after each,
// then `git diff --exit-code` on it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const run = (cmd: string[]) => {
  const p = Bun.spawnSync(cmd, { cwd: root, env: process.env });
  if (p.exitCode !== 0)
    console.error(p.stdout.toString() + p.stderr.toString());
  return p.exitCode;
};
const hash = () =>
  new Bun.CryptoHasher("sha256")
    .update(readFileSync(join(root, "src/queries/generated.ts")))
    .digest("hex");
const generate = () =>
  run([
    "bunx",
    "reylo",
    "generate",
    "src/queries/**/*.sql",
    "-g",
    "typescript",
    "--out",
    "src/queries/generated.ts",
  ]);

// The dev database is rebuilt when it is missing or older than any migration.
const devDbStale = () => {
  const db = join(root, ".dev/kb.sqlite");
  if (!existsSync(db)) return true;
  const built = statSync(db).mtimeMs;
  const dir = join(root, "migrations");
  return readdirSync(dir).some((f) => statSync(join(dir, f)).mtimeMs > built);
};

if (import.meta.main) {
  if (devDbStale() && run(["bun", "run", "db:dev"]) !== 0) process.exit(1);
  if (generate() !== 0) process.exit(1);
  const first = hash();
  if (generate() !== 0) process.exit(1);
  const second = hash();
  if (first !== second) {
    console.error("generated.ts differs between two runs");
    process.exit(1);
  }
  process.exit(
    run(["git", "diff", "--exit-code", "--", "src/queries/generated.ts"]),
  );
}
