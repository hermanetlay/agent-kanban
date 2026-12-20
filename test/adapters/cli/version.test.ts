import { afterEach, expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import {
  cliHome,
  type Home,
  kb,
  rawSqlAt,
  storeDbSnapshot,
} from "./helpers.ts";

const homes: Home[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) home.restore();
});

const setUserVersion = async (home: Home, version: number): Promise<void> => {
  await rawSqlAt(home, `PRAGMA user_version = ${version}`);
};

/** True when `label` and `n` appear together on one output line, in either order. */
const hasLabeledNumber = (text: string, label: string, n: number): boolean =>
  new RegExp(
    `(?:\\b${label}\\b[^\\n]*\\b${n}\\b|\\b${n}\\b[^\\n]*\\b${label}\\b)`,
    "i",
  ).test(text);

test("TC-CLI-003 kb --version", async () => {
  const home = await cliHome(seedF2());
  homes.push(home);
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
  const fresh = await cliHome(seedF2());
  homes.push(fresh);
  await setUserVersion(fresh, 0);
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
  const home = await cliHome(seedF2());
  homes.push(home);
  const before = await storeDbSnapshot(home);
  const r = await kb(home, ["migrate"]);
  expect(r.stdout + r.stderr).toMatch(/not available/i);
  expect(r.exit).toBe(9);
  const after = await storeDbSnapshot(home);
  expect(after.sha256).toBe(before.sha256);
  expect(after.rows).toEqual(before.rows);
});
