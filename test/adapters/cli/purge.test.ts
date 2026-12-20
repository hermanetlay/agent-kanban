import { expect, test } from "bun:test";
import { seedF2, snapshot } from "../../support/index.ts";
import { errOf, kb } from "./helpers.ts";

test("TC-CLI-040 purge without a terminal needs --yes", async () => {
  const home = await seedF2();
  const before = await snapshot();
  const r = await kb(home, ["ticket", "purge", "LPF1-2"], { tty: false });
  expect(r.exit).toBe(5);
  const e = errOf(r);
  expect(e.code).toBe("confirmation_required");
  expect(e).toHaveProperty("message");
  expect(e).toHaveProperty("command");
  expect(r.stdout).toBe("");
  expect(await snapshot()).toEqual(before);

  expect(
    (await kb(home, ["ticket", "purge", "LPF1-2", "--yes"], { tty: false }))
      .exit,
  ).toBe(0);
  expect((await kb(home, ["ticket", "get", "LPF1-2"])).exit).toBe(11);
});
