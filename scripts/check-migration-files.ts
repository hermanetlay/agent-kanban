// Static rules for migration files (TC-DATA-022, RFC-0002 §6). Shared by the unit test and CI.
// Run: bun run scripts/check-migration-files.ts
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface MigrationFile {
  name: string;
  text: string;
}

const stripComments = (t: string) => t.replace(/--.*$/gm, "");

/** Returns a list of problems; empty means the files follow the rules. */
export const checkMigrationFiles = (files: MigrationFile[]): string[] => {
  const problems: string[] = [];
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
  sorted.forEach((f, i) => {
    const m = f.name.match(/^(\d{4})_.+\.sql$/);
    if (!m) {
      problems.push(`${f.name}: name must match NNNN_name.sql`);
      return;
    }
    const n = Number(m[1]);
    if (n !== i + 1)
      problems.push(`${f.name}: gap in numbering, expected ${i + 1}`);
    const body = stripComments(f.text);
    if (/"[^"]*"/.test(body))
      problems.push(`${f.name}: double-quoted string or identifier (DQS=0)`);
    if (/create\s+trigger/i.test(body))
      problems.push(
        `${f.name}: CREATE TRIGGER is not allowed (split on semicolons)`,
      );
    const stmts = body
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    const last = stmts[stmts.length - 1] ?? "";
    const v = last.match(/^PRAGMA\s+user_version\s*=\s*(\d+)$/i);
    if (!v)
      problems.push(
        `${f.name}: last statement must be PRAGMA user_version = ${n}`,
      );
    else if (Number(v[1]) !== n)
      problems.push(`${f.name}: user_version is ${v[1]}, expected ${n}`);
  });
  return problems;
};

if (import.meta.main) {
  const dir = join(resolve(import.meta.dir, ".."), "migrations");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
  const problems = checkMigrationFiles(files);
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
