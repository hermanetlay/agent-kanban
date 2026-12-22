import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { Glob } from "bun";

// Addendum A §6.2: the MCP adapter imports only the client and libraries,
// never src/core or src/adapters/cli. Read the import statements and fail on anything else.
const root = resolve(import.meta.dir, "..");
const mcpDir = join(root, "src/adapters/mcp");
const clientDir = join(root, "src/client");
const importRe =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

const files = [
  ...new Glob("**/*.{ts,tsx}").scanSync({ cwd: mcpDir, absolute: true }),
];

const violations = files.flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(importRe)].flatMap((m) => {
    const spec = m[1] ?? m[2] ?? m[3] ?? "";
    if (!spec.startsWith(".")) return []; // libraries
    const target = resolve(dirname(file), spec);
    const inMcp = target === mcpDir || target.startsWith(`${mcpDir}/`);
    const inClient = target === clientDir || target.startsWith(`${clientDir}/`);
    return inMcp || inClient ? [] : [`${relative(root, file)} imports ${spec}`];
  }),
);

test("TC-CON-014 the MCP adapter imports only src/client and libraries", () => {
  expect(violations).toEqual([]);
});
