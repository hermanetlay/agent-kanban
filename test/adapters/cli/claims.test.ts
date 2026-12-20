import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { errOf, kb } from "./helpers.ts";

test("TC-CLI-017 claim exit codes", async () => {
  const home = await seedF2();
  const a = await kb(home, ["ticket", "claim", "LPF1-1", "--as", "a"]);
  const b = await kb(home, ["ticket", "claim", "LPF1-1", "--as", "b"]);
  const c = await kb(home, ["ticket", "release", "LPF1-1", "--as", "b"]);
  const d = await kb(home, ["ticket", "release", "LPF1-1", "--as", "a"]);
  expect([a.exit, b.exit, c.exit, d.exit]).toEqual([0, 20, 21, 0]);
  expect(errOf(b).holder).toBe("a");
});
