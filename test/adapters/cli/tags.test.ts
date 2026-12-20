import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { errOf, kb } from "./helpers.ts";

test("TC-CLI-032 tag commands", async () => {
  const home = await seedF2();
  await kb(home, ["ticket", "update", "LPF1-1", "--tag", "a", "--tag", "c"]);
  await kb(home, ["ticket", "update", "LPF1-2", "--tag", "b"]);
  await kb(home, ["ticket", "update", "LPF1-3", "--tag", "existing"]);
  await kb(home, ["ticket", "claim", "LPF1-2", "--as", "agent-a"]);

  expect((await kb(home, ["tag", "list"])).stdout).toContain("a");

  expect((await kb(home, ["tag", "rename", "c", "d"])).exit).toBe(0);
  const dup = await kb(home, ["tag", "rename", "a", "existing"]);
  expect(dup.exit).not.toBe(0);
  expect(dup.stderr).toContain("merge");

  const merged = await kb(home, ["tag", "merge", "existing", "--into", "d"]);
  expect(merged.exit).toBe(0);
  expect(merged.stdout).toContain("LPF1-3");

  const claimed = await kb(home, ["tag", "merge", "b", "--into", "d"]);
  expect(claimed.exit).toBe(23);
  expect(errOf(claimed).code).toBe("tag_in_use");
  expect(claimed.stderr).toContain("agent-a");

  const force = await kb(home, ["tag", "merge", "b", "--into", "d", "--force"]);
  expect(force.exit).toBe(2);
  expect(errOf(force).code).toBe("invalid_input");
});
