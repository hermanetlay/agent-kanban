import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { Glob } from "bun";

// Core services call generated queries only through effect(...), never .run()
// (RFC-0002 section 8): .run() on an Effect SqlClient throws.
const root = resolve(import.meta.dir, "..");
const coreDir = join(root, "src/core");
const files = [
  ...new Glob("**/*.{ts,tsx}").scanSync({ cwd: coreDir, absolute: true }),
];

const importRe =
  /import\s*\{([^}]*)\}\s*from\s*["'][^"']*queries\/generated(?:\.ts)?["']/g;

test("TC-DATA-034 core services never call a generated query with .run()", () => {
  const violations: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(importRe)) {
      const names = (m[1] ?? "")
        .split(",")
        .map(
          (n) =>
            n
              .trim()
              .split(/\s+as\s+/)
              .pop() ?? "",
        )
        .filter(Boolean);
      for (const name of names) {
        if (
          new RegExp(`\\b${name}\\s*\\.(run|runSync|try|bindClient)\\b`).test(
            text,
          )
        )
          violations.push(`${relative(root, file)} calls ${name}.run`);
      }
    }
  }
  expect(violations).toEqual([]);
});
