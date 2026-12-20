import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { cliHome, errOf, kb } from "./helpers.ts";

test("TC-CLI-032 tag commands", async () => {
  const home = await cliHome(seedF2());
  try {
    await kb(home, [
      "ticket",
      "update",
      "LPF1-1",
      "--tag-add",
      "a",
      "--tag-add",
      "c",
    ]);
    await kb(home, ["ticket", "update", "LPF1-2", "--tag-add", "b"]);
    await kb(home, ["ticket", "update", "LPF1-3", "--tag-add", "existing"]);
    await kb(home, ["ticket", "claim", "LPF1-2", "--as", "agent-a"]);

    expect((await kb(home, ["tag", "list"])).stdout).toContain("a");

    expect((await kb(home, ["tag", "rename", "c", "d"])).exit).toBe(0);
    // rename to an existing tag is tag_exists (decided 2026-12-19); use merge instead
    const dup = await kb(home, ["tag", "rename", "a", "existing"]);
    expect(dup.exit).toBe(7);
    expect(errOf(dup).code).toBe("tag_exists");
    expect(dup.stderr).toContain("merge");

    // multi-source merge: a and existing -> d
    const merged = await kb(home, [
      "tag",
      "merge",
      "a",
      "existing",
      "--into",
      "d",
    ]);
    expect(merged.exit).toBe(0);
    expect(merged.stdout).toContain("LPF1-1");
    expect(merged.stdout).toContain("LPF1-3");

    const claimed = await kb(home, ["tag", "merge", "b", "--into", "d"]);
    expect(claimed.exit).toBe(23);
    expect(errOf(claimed).code).toBe("tag_in_use");
    expect(claimed.stderr).toContain("agent-a");

    const force = await kb(home, [
      "tag",
      "merge",
      "b",
      "--into",
      "d",
      "--force",
    ]);
    expect(force.exit).toBe(2);
    expect(errOf(force).code).toBe("invalid_input");
  } finally {
    home.restore();
  }
});
