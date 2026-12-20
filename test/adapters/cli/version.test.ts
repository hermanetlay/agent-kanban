import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { seedF2, seedHome, tmpKbHome } from "../../support/index.ts";
import { kb } from "./helpers.ts";

const seeded = async () => {
  const home = tmpKbHome();
  await seedHome(home, seedF2());
  return home;
};

const setUserVersion = (file: string, version: number): void => {
  const db = new Database(file);
  try {
    db.run(`PRAGMA user_version = ${version}`);
  } finally {
    db.close();
  }
};

/** Schema and all table rows as plain data, read from the store's own file. */
const storeSnapshot = (file: string) => {
  const db = new Database(file);
  try {
    const schema = db
      .query(
        "select type, name, tbl_name, sql from sqlite_master order by type, name",
      )
      .all();
    const tables = (
      db
        .query(
          "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
        )
        .all() as Array<{ name: string }>
    ).map((r) => r.name);
    const rows: Record<string, unknown[]> = {};
    for (const name of tables)
      rows[name] = db.query(`select * from "${name}" order by rowid`).all();
    return { schema, rows };
  } finally {
    db.close();
  }
};

/** True when `label` and `n` appear together on one output line, in either order. */
const hasLabeledNumber = (text: string, label: string, n: number): boolean =>
  new RegExp(
    `(?:\\b${label}\\b[^\\n]*\\b${n}\\b|\\b${n}\\b[^\\n]*\\b${label}\\b)`,
    "i",
  ).test(text);

test("TC-CLI-003 kb --version", async () => {
  const home = await seeded();
  const r = await kb(home, ["--version"]);
  expect(r.exit).toBe(0);
  for (const re of [
    /contract/i,
    /expected/i,
    /stored|schema/i,
    /sqlite/i,
    /pinned/i,
  ])
    expect(r.stdout).toMatch(re);
  expect(hasLabeledNumber(r.stdout, "expected", 1)).toBe(true);
  expect(hasLabeledNumber(r.stdout, "stored", 1)).toBe(true);

  // Second case: the store is at user_version 0 (outdated, not migrated by --version).
  const fresh = await seeded();
  setUserVersion(fresh.file, 0);
  const r2 = await kb(fresh, ["--version"]);
  expect(r2.exit).toBe(0);
  for (const re of [
    /contract/i,
    /expected/i,
    /stored|schema/i,
    /sqlite/i,
    /pinned/i,
  ])
    expect(r2.stdout).toMatch(re);
  expect(hasLabeledNumber(r2.stdout, "expected", 1)).toBe(true);
  expect(hasLabeledNumber(r2.stdout, "stored", 0)).toBe(true);
});

test("TC-CLI-031 kb migrate in v1", async () => {
  const home = await seeded();
  const before = storeSnapshot(home.file);
  const r = await kb(home, ["migrate"]);
  expect(r.stdout + r.stderr).toMatch(/not available/i);
  expect(r.exit).toBe(9);
  expect(storeSnapshot(home.file)).toEqual(before);
});
