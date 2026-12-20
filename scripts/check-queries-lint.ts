// TC-DATA-029: `reylo lint src/queries` passes against the dev database.
// Builds .dev/kb.sqlite first, runs the linter, and fails on any missing-index line
// not covered by an exact query name listed in docs/query-index-waivers.md.
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const run = (cmd: string[]) => {
  const p = Bun.spawnSync(cmd, { cwd: root, env: process.env });
  return {
    code: p.exitCode,
    out: p.stdout.toString() + p.stderr.toString(),
  };
};

export const parseWaivers = (text: string): string[] =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));

const queryName = (line: string): string | undefined => {
  const match = /^\s*(.+?\.sql):\d+:\d+:/.exec(line);
  return match ? basename(match[1] as string).replace(/\.sql$/, "") : undefined;
};

export const unwaived = (output: string, waivers: string[]): string[] => {
  const names = new Set(waivers.map((w) => w.trim()).filter(Boolean));
  return output
    .split("\n")
    .filter((l) => /missing index|no index|full scan/i.test(l))
    .filter((l) => !/^\s*(?:\S+\s+)?Missing indexes:/i.test(l))
    .filter((l) => !/^\s*✓\s+No errors or missing indexes/i.test(l))
    .filter((l) => {
      const name = queryName(l);
      return name === undefined || !names.has(name);
    });
};

if (import.meta.main) {
  const build = run(["bun", "run", "db:dev"]);
  if (build.code !== 0) {
    console.error(build.out);
    process.exit(1);
  }
  const lint = run(["bunx", "reylo", "lint", "src/queries"]);
  console.log(lint.out);
  const waiverFile = join(root, "docs/query-index-waivers.md");
  const waivers = parseWaivers(
    existsSync(waiverFile) ? readFileSync(waiverFile, "utf8") : "",
  );
  const bad = unwaived(lint.out, waivers);
  for (const l of bad) console.error(`not waived: ${l}`);
  process.exit(lint.code !== 0 || bad.length ? 1 : 0);
}
