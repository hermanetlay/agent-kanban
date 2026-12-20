import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { cliHome, errOf, kb } from "./helpers.ts";

test("TC-CLI-017 claim exit codes", async () => {
  const home = await cliHome(seedF2());
  try {
    const a = await kb(home, ["ticket", "claim", "LPF1-1", "--as", "a"]);
    const b = await kb(home, ["ticket", "claim", "LPF1-1", "--as", "b"]);
    const c = await kb(home, ["ticket", "release", "LPF1-1", "--as", "b"]);
    const d = await kb(home, [
      "ticket",
      "release",
      "LPF1-1",
      "--as",
      "b",
      "--force",
    ]);
    expect([a.exit, b.exit, c.exit, d.exit]).toEqual([0, 20, 21, 0]);
    expect(errOf(b).code).toBe("already_claimed");
    expect(errOf(b).holder).toBe("a");
    expect(errOf(c).code).toBe("not_claim_holder");
  } finally {
    home.restore();
  }
});
