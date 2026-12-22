import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { commandOperations } from "../../src/adapters/cli/index.ts";
import { operations } from "../../src/client/index.ts";

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory()
      ? sources(path)
      : path.endsWith(".ts")
        ? [path]
        : [];
  });

describe("CLI command operations", () => {
  test("TC-CON-004 the CLI's operation list is what the command files call", () => {
    const called = new Set<string>();
    for (const file of sources("src/adapters/cli")) {
      for (const m of readFileSync(file, "utf8").matchAll(/client\.(\w+)\(/g)) {
        called.add(m[1] as string);
      }
    }
    expect([...commandOperations].sort()).toEqual([...called].sort());
    // Every operation marked C has a command, and no command calls an operation off the table.
    for (const [name, op] of Object.entries(operations)) {
      expect(op.surfaces.includes("C"), name).toBe(called.has(name));
    }
  });
});
