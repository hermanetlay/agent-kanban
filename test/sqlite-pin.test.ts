import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const pinned = readFileSync(
  join(import.meta.dir, "../sqlite.version"),
  "utf8",
).match(/^version=(.+)$/m)?.[1];

test("the loaded SQLite is the pinned version", () => {
  const db = new Database(":memory:");
  expect(db.query("select sqlite_version() as v").get()).toEqual({ v: pinned });
});

test("the pinned build has double-quoted strings off", () => {
  const db = new Database(":memory:");
  const opts = db.query("pragma compile_options").all() as {
    compile_options: string;
  }[];
  expect(opts.map((o) => o.compile_options)).toContain("DQS=0");
  expect(() => db.query(`select "x"`).get()).toThrow();
});
