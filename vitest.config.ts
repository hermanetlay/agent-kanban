import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { defineConfig } from "vitest/config";

// Only for the oracle files; everything else runs with `bun test`.
// Run it on Bun (`bun --bun ...`), because the core needs `bun:sqlite`.
export default defineConfig({
  plugins: [
    {
      // Bun imports these files as text. Vite needs to be told to.
      name: "text-imports",
      enforce: "pre",
      load(id) {
        const file = id.split("?")[0] ?? id;
        if (file.endsWith(".sql") || file.endsWith("sqlite.version"))
          return `export default ${JSON.stringify(readFileSync(file, "utf8"))}`;
      },
      // Bun's own `import.meta.dir`, which Vite does not provide.
      transform: (code, id) =>
        code.replace(/\bimport\.meta\.dir\b/g, JSON.stringify(dirname(id))),
    },
  ],
  test: { include: ["test/oracles/**/*.oracle.ts"] },
});
