import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { kb } from "./helpers.ts";

test("TC-CLI-035 stdin is only read when asked", async () => {
  const home = await seedF2();
  let reads = 0;
  const spy = {
    read: () => {
      reads++;
      return null;
    },
  };
  const withIn = await kb(home, ["ticket", "list"], {
    stdin: "garbage",
    stdinSpy: spy,
  } as any);
  const without = await kb(home, ["ticket", "list"]);
  expect(withIn.stdout).toBe(without.stdout);
  expect(reads).toBe(0);
});
