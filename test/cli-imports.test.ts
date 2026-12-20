import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { Glob } from "bun";

// Addendum A §6.2: the CLI adapter imports only the client and libraries,
// never src/core. Read the import statements and fail on anything else.
const root = resolve(import.meta.dir, "..");
const cliDir = join(root, "src/adapters/cli");
const clientDir = join(root, "src/client");
const importRe =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

const files = [
  ...new Glob("**/*.{ts,tsx}").scanSync({ cwd: cliDir, absolute: true }),
];

const violations = files.flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(importRe)].flatMap((m) => {
    const spec = m[1] ?? m[2] ?? m[3] ?? "";
    if (!spec.startsWith(".")) return []; // libraries
    const target = resolve(dirname(file), spec);
    const inCli = target === cliDir || target.startsWith(`${cliDir}/`);
    const inClient = target === clientDir || target.startsWith(`${clientDir}/`);
    return inCli || inClient ? [] : [`${relative(root, file)} imports ${spec}`];
  }),
);

test("TC-CON-014 the CLI adapter imports only src/client and libraries", () => {
  expect(violations).toEqual([]);
});
