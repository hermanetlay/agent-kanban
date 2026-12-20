import { expect, test } from "bun:test";
import { seedF1 } from "../../support/index.ts";
import { cliHome, kb } from "./helpers.ts";

test("TC-CLI-011 relationship type commands", async () => {
  const home = await cliHome(seedF1());
  try {
    const list = async () => (await kb(home, ["reltype", "list"])).stdout;
    expect(await list()).toContain("depends-on");
    expect(
      (await kb(home, ["reltype", "add", "needs", "needed-by", "--blocking"]))
        .exit,
    ).toBe(0);
    const l = await list();
    expect(l).toContain("needs");
    expect(l).toContain("needed-by");
    expect((await kb(home, ["reltype", "remove", "needs"])).exit).toBe(0);
    expect(await list()).not.toContain("needs");
  } finally {
    home.restore();
  }
});
