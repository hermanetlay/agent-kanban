// Builds dist/kb. Run: bun run build
// On macOS the pinned SQLite is built first and embedded in the executable; the
// executable extracts it at startup (src/core/embedded-sqlite.ts). Elsewhere Bun's
// built-in SQLite is used (RFC-0002 §7), so nothing is embedded. The executable is
// signed ad hoc, which is all Apple Silicon needs to run a binary built on this Mac.
import { resolve } from "node:path";
import { EMBEDDED_SQLITE_NAME } from "../src/core/embedded-sqlite.ts";
import { sqliteLibPath } from "./sqlite-lib.ts";

const root = resolve(import.meta.dir, "..");
const mac = process.platform === "darwin";

const run = (cmd: string[]) => {
  const p = Bun.spawnSync(cmd, {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (p.exitCode !== 0) process.exit(p.exitCode ?? 1);
};

if (mac) run(["bun", "run", "scripts/sqlite-build.ts"]);

run([
  "bun",
  "build",
  "--compile",
  "src/main.ts",
  ...(mac ? [sqliteLibPath()] : []),
  // The embedded file keeps its plain name so the executable can find it.
  `--asset-naming=[name].[ext]`,
  "--outfile",
  "dist/kb",
]);

if (mac) run(["codesign", "--force", "-s", "-", "dist/kb"]);

console.log(
  mac
    ? `built dist/kb with ${EMBEDDED_SQLITE_NAME} embedded`
    : "built dist/kb (SQLite is Bun's built-in)",
);
