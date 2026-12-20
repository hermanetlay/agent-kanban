import { expect, test } from "bun:test";
import { seedF2, seedHome, tmpKbHome } from "../../support/index.ts";
import { kb } from "./helpers.ts";

// BLOCKED-BY impl1: runCli/kb have no lazy stdin reader hook yet (`Opts.stdin` is
// a plain string, `stdinSpy` is dropped, and runCli passes the string straight
// through), so `reads` below is always 0. Once impl1 wires a lazy reader, this
// test must pass that reader through kb and assert on its read count.
test("TC-CLI-035 stdin is only read when asked", async () => {
  const home = tmpKbHome();
  await seedHome(home, seedF2());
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
