import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { Glob } from "bun";

const root = resolve(import.meta.dir, "../..");
const src = resolve(root, "src");

// `.run(` on a reylo query value is forbidden: services use effect(query, params).
// Allowed: Effect.run*, Bun/Database calls and the generated file itself.
const runCall = /\.run\(/;
const allowed = [
  /Effect\.run\w*\(/, // Effect.runPromise( etc.
  /Migrator\.run\(/, // SqliteMigrator.run applies migrations
  /\bdb\.run\(/, // bun:sqlite Database.run
  /\bDatabase\b/,
];

export const findRunCalls = (text: string): { line: number; text: string }[] =>
  text
    .split("\n")
    .flatMap((l, i) =>
      runCall.test(l) && !allowed.some((a) => a.test(l))
        ? [{ line: i + 1, text: l.trim() }]
        : [],
    );

describe("no .run() calls", () => {
  test("TC-DATA-034 the checker flags a .run() on a query value", () => {
    expect(
      findRunCalls("const r = yield* listTickets.run(client, p);"),
    ).toHaveLength(1);
    expect(
      findRunCalls("await Effect.runPromise(x); db.run('x')"),
    ).toHaveLength(0);
  });

  test("TC-DATA-034 core services never call .run()", () => {
    const hits: string[] = [];
    for (const f of new Glob("**/*.{ts,tsx}").scanSync({
      cwd: src,
      absolute: true,
    })) {
      if (f.endsWith("queries/generated.ts")) continue;
      for (const h of findRunCalls(readFileSync(f, "utf8")))
        hits.push(`${relative(root, f)}:${h.line}: ${h.text}`);
    }
    expect(hits).toEqual([]);
  });
});
