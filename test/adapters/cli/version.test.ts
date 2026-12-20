import { expect, test } from "bun:test";
import { dbSnapshot, seedF2 } from "../../support/index.ts";
import { kb } from "./helpers.ts";

test("TC-CLI-003 kb --version", async () => {
  const home = await seedF2();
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
  // second case: store at user_version 0 (fresh, nothing created yet)
  const fresh = await seedF2();
  fresh.setUserVersion?.(0);
  const r2 = await kb(fresh, ["--version"]);
  expect(r2.exit).toBe(0);
});

test("TC-CLI-031 kb migrate in v1", async () => {
  const home = await seedF2();
  const before = await dbSnapshot();
  const r = await kb(home, ["migrate"]);
  expect(r.stdout + r.stderr).toMatch(/not available/i);
  expect(r.exit).toBe(9);
  expect(await dbSnapshot()).toEqual(before);
});
