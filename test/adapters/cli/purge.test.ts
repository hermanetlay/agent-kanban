import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { cliHome, errOf, kb, storeSnapshot } from "./helpers.ts";

test("TC-CLI-040 purge without a terminal needs --yes", async () => {
  const home = await cliHome(seedF2());
  try {
    const before = await storeSnapshot(home);
    const r = await kb(home, ["ticket", "purge", "LPF1-2"], { tty: false });
    expect(r.exit).toBe(5);
    const e = errOf(r);
    expect(e.code).toBe("confirmation_required");
    expect(e).toHaveProperty("message");
    expect(e).toHaveProperty("command");
    expect(r.stdout).toBe("");
    expect(await storeSnapshot(home)).toEqual(before);

    expect(
      (await kb(home, ["ticket", "purge", "LPF1-2", "--yes"], { tty: false }))
        .exit,
    ).toBe(0);
    expect((await kb(home, ["ticket", "get", "LPF1-2"])).exit).toBe(11);
  } finally {
    home.restore();
  }
});
