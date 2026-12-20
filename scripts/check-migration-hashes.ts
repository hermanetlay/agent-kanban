// TC-DATA-026: shipped migration files are never edited. CI check, runs before the tests.
// migrations/released.json is { "0001_init.sql": "<sha256>", ... } for every released file.
// A changed or deleted released file fails, naming it; new unreleased files are allowed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const sha256 = (text: Uint8Array | string): string =>
  new Bun.CryptoHasher("sha256").update(text).digest("hex");

export const checkHashes = (
  released: Record<string, string>,
  current: Record<string, string>,
): string[] =>
  Object.entries(released).flatMap(([file, hash]) => {
    if (!(file in current)) return [`${file}: released file was deleted`];
    return sha256(current[file] ?? "") === hash
      ? []
      : [`${file}: released file was changed`];
  });

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const dir = join(root, "migrations");
  const recordFile = join(dir, "released.json");
  if (!existsSync(recordFile)) {
    console.log("no migrations/released.json: nothing is released yet");
    process.exit(0);
  }
  const released = JSON.parse(readFileSync(recordFile, "utf8")) as Record<
    string,
    string
  >;
  const current = Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => [f, readFileSync(join(dir, f), "utf8")]),
  );
  const problems = checkHashes(released, current);
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
