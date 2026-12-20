import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const pinned = readFileSync(
  join(import.meta.dir, "../sqlite.version"),
  "utf8",
).match(/^version=(.+)$/m)?.[1];
const mac = process.platform === "darwin";
const minimum = [3, 37, 0];

const atLeast = (v: string, min: number[]) => {
  const p = v.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((p[i] ?? 0) !== min[i]) return (p[i] ?? 0) > (min[i] ?? 0);
  }
  return true;
};

// macOS: the pinned build is loaded with setCustomSQLite.
test.skipIf(!mac)("TC-DATA-015 the loaded SQLite is the pinned version", () => {
  const db = new Database(":memory:");
  expect(db.query("select sqlite_version() as v").get()).toEqual({ v: pinned });
});

test.skipIf(!mac)(
  "TC-DATA-015 the pinned build has double-quoted strings off",
  () => {
    const db = new Database(":memory:");
    const opts = db.query("pragma compile_options").all() as {
      compile_options: string;
    }[];
    expect(opts.map((o) => o.compile_options)).toContain("DQS=0");
    expect(() => db.query(`select "x"`).get()).toThrow();
  },
);

// Linux: Bun's built-in SQLite is used (decided 2026-12-18). Only the floor is checked.
test.skipIf(mac)(
  "TC-DATA-015 the built-in SQLite meets the minimum version",
  () => {
    const db = new Database(":memory:");
    const row = db.query("select sqlite_version() as v").get() as { v: string };
    expect(atLeast(row.v, minimum)).toBe(true);
  },
);
