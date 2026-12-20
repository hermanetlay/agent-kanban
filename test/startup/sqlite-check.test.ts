// Startup checks of RFC-0002 §7. Assumed API (RFC-0003 §6): src/core/index.ts exports
// `StoreLiveWith({ loadSqlite })`, where `loadSqlite: () => Effect<{ version: string }>`
// replaces the library loader, and `SqliteUnsupported` (code sqlite_unsupported, exit 34).
import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import {
  loadCore,
  productExitOf,
  runCli,
  tmpKbHome,
} from "../support/index.ts";
import { tmpDirTracked } from "../support/tmp.ts";

const root = resolve(import.meta.dir, "../..");
const mac = process.platform === "darwin";

const buildStore = async (version: string) => {
  const core = await loadCore();
  expect(core?.StoreLiveWith).toBeDefined();
  const kb = tmpKbHome();
  try {
    const layer = core
      .StoreLiveWith({
        loadSqlite: () => Effect.succeed({ version }),
      })
      .pipe(Layer.provide(BunServices.layer));
    return await Effect.runPromise(
      Effect.flip(Effect.scoped(Layer.build(layer))) as Effect.Effect<{
        code: string;
        message: string;
        found?: string;
        required?: string;
      }>,
    );
  } finally {
    kb.restore();
  }
};

// Runs the store layer in a child process, because setCustomSQLite works only once per process.
const storeInChild = (lib: string) => {
  const dir = tmpDirTracked("kb-startup-");
  const script = join(dir, "start.ts");
  writeFileSync(
    script,
    `import { Effect, Layer } from "effect";
import { BunServices } from "@effect/platform-bun";
import * as core from ${JSON.stringify(join(root, "src/core/index.ts"))};
const r = await Effect.runPromise(Effect.flip(Effect.scoped(Layer.build(core.StoreLive.pipe(Layer.provide(BunServices.layer))))).pipe(Effect.map((e) => ({ code: e.code, message: e.message }))));
console.log(JSON.stringify(r));
`,
  );
  const p = Bun.spawnSync(["bun", script], {
    cwd: root,
    env: {
      ...process.env,
      KB_SQLITE_LIB: lib,
      KB_HOME: join(dir, "store"),
    },
  });
  return { out: p.stdout.toString().trim(), err: p.stderr.toString() };
};

describe("sqlite startup check", () => {
  test("TC-REL-003 a library below the minimum is refused", async () => {
    const e = await buildStore("3.36.0");
    expect(e.code).toBe("sqlite_unsupported");
    expect(e.message).toContain("3.36.0");
    expect(e.message).toContain("3.37");
    expect(e).toMatchObject({ found: "3.36.0", required: "3.37.0" });
    expect(await productExitOf(e.code)).toBe(34);
  });

  test.skipIf(!mac)("TC-REL-005 a library that cannot be loaded", async () => {
    const dir = tmpDirTracked("kb-lib-");
    const text = join(dir, "not-a-library.dylib");
    writeFileSync(text, "this is not a shared library");
    for (const lib of [text, join(dir, "missing.dylib")]) {
      const { out } = storeInChild(lib);
      const e = JSON.parse(out) as { code: string };
      expect(e.code).toBe("sqlite_unsupported");
      expect(await productExitOf(e.code)).toBe(34);
    }
  });

  test("TC-REL-006 a source build without KB_SQLITE_LIB warns, and a library below the minimum fails", async () => {
    const without = await runCli(["board", "list"], {
      env: { KB_SQLITE_LIB: undefined },
    });
    expect(without.exit).toBe(0);
    expect(without.stderr).toContain("KB_SQLITE_LIB");
    const lib = mac
      ? join(root, ".dev/lib/libsqlite3.dylib")
      : join(root, ".dev/lib/libsqlite3.so");
    const withLib = await runCli(["board", "list"], {
      env: { KB_SQLITE_LIB: lib },
    });
    expect(withLib.stderr).not.toContain("KB_SQLITE_LIB");
    const below = await buildStore("3.36.0");
    expect(below.code).toBe("sqlite_unsupported");
  });
});
