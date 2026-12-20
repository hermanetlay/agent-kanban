import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { forbiddenImports } from "../support/index.ts";

const src = resolve(import.meta.dir, "../../src");

describe("architecture", () => {
  test("TC-CON-017 the core imports no network or child-process module", () => {
    const coreDir = resolve(src, "core");
    expect(existsSync(coreDir)).toBe(true);
    const hits = forbiddenImports(coreDir, [
      /^(node:)?net$/,
      /^(node:)?https?$/,
      /^(node:)?child_process$/,
      /^(node:)?dgram$/,
      /^(node:)?tls$/,
      /^(node:)?http2$/,
    ]);
    expect(hits).toEqual([]);
  });

  test("TC-CON-017 the core does not call Bun.spawn", async () => {
    const { Glob } = await import("bun");
    const { readFileSync } = await import("node:fs");
    const hits = [
      ...new Glob("**/*.ts").scanSync({
        cwd: resolve(src, "core"),
        absolute: true,
      }),
    ].filter((f) =>
      /Bun\.(spawn|spawnSync|serve)\b/.test(readFileSync(f, "utf8")),
    );
    expect(hits).toEqual([]);
  });

  test("TC-CON-014 the CLI imports only KanbanClient", () => {
    // Anything under src/core or src/queries (types from src/client are fine).
    const cliDir = resolve(src, "adapters/cli");
    expect(existsSync(cliDir)).toBe(true);
    const hits = forbiddenImports(cliDir, [
      /(^|\/)core(\/|$)/,
      /(^|\/)queries(\/|$)/,
    ]);
    expect(hits).toEqual([]);
  });
});
