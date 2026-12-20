import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Effect, Result } from "effect";
import { rawSql, withCore } from "../support/index.ts";
import { tmpDirTracked } from "../support/tmp.ts";

const root = resolve(import.meta.dir, "../..");
const pinned = readFileSync(join(root, "sqlite.version"), "utf8").match(
  /^version=(.+)$/m,
)?.[1];
const mac = process.platform === "darwin";

const atLeast = (v: string, min: number[]) => {
  const p = v.split(".").map(Number);
  for (let i = 0; i < 3; i++)
    if ((p[i] ?? 0) !== (min[i] ?? 0)) return (p[i] ?? 0) > (min[i] ?? 0);
  return true;
};

describe.skipIf(!mac)("DQS=0 (macOS, pinned build)", () => {
  test("TC-DATA-014 double-quoted strings fail", async () => {
    const [a, b] = await withCore(
      Effect.gen(function* () {
        const a = yield* Effect.result(rawSql(`select "x"`));
        const b = yield* Effect.result(
          rawSql(
            `insert into boards (id, name, created) values ("x", "y", "z")`,
          ),
        );
        return [a, b] as const;
      }),
    );
    for (const e of [a, b]) {
      expect(Result.isFailure(e)).toBe(true);
      if (Result.isFailure(e))
        expect(JSON.stringify(e.failure)).toContain("SQLITE_ERROR");
    }
    // The Effect client hides the message; the driver gives the SQLite text.
    const db = new Database(":memory:");
    expect(() => db.query(`select "x"`).get()).toThrow(/no such column/);
  });
});

describe("sqlite library", () => {
  test("TC-DATA-015 the loaded SQLite is the pinned version with DQS=0", async () => {
    const r = await withCore(
      Effect.gen(function* () {
        const v = (yield* rawSql<{ v: string }>(
          "select sqlite_version() as v",
        ))[0]?.v;
        const opts = (yield* rawSql<{ compile_options: string }>(
          "pragma compile_options",
        )).map((o) => o.compile_options);
        return { v: v ?? "", opts };
      }),
    );
    if (mac) {
      expect(r.v).toBe(pinned ?? "");
      expect(r.opts).toContain("DQS=0");
      expect(r.opts).not.toContain("ENABLE_LOAD_EXTENSION");
    } else {
      expect(atLeast(r.v, [3, 37, 0])).toBe(true);
    }
  });

  test.skipIf(!mac)(
    "TC-REL-002 the test preload loads the pinned library first",
    async () => {
      const dir = tmpDirTracked("kb-preload-");
      const script = join(dir, "version.ts");
      writeFileSync(
        script,
        `import { Database } from "bun:sqlite";\nconsole.log(new Database(":memory:").query("select sqlite_version() as v").get().v);\n`,
      );
      const empty = join(dir, "empty.toml");
      writeFileSync(empty, "");
      const run = (args: string[]) =>
        Bun.spawnSync(["bun", ...args, script], {
          cwd: dir,
          env: { ...process.env },
        })
          .stdout.toString()
          .trim();
      const withPreload = run([
        `--config=${join(root, "bunfig.toml")}`,
        `--preload=${join(root, "test/preload.ts")}`,
      ]);
      const without = run([`--config=${empty}`]);
      expect(withPreload).toBe(pinned ?? "");
      expect(without).not.toBe(pinned ?? "");
    },
  );
});
