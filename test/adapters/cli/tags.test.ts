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
    await kb(home, [
      "ticket",
      "update",
      "LPF1-3",
      "--tag-add",
      "a",
      "--tag-add",
      "d",
    ]);
    await kb(home, ["ticket", "claim", "LPF1-2", "--as", "agent-a"]);

    expect((await kb(home, ["tag", "list"])).stdout).toContain("a");

    // Delete with a replacement that already exists: LPF1-1 keeps `c` once,
    // LPF1-3 gets `c`, and both changed tickets are printed.
    const replaced = await kb(home, [
      "tag",
      "delete",
      "a",
      "--replace-with",
      "c",
    ]);
    expect(replaced.exit).toBe(0);
    expect(replaced.stdout).toContain("LPF1-1");
    expect(replaced.stdout).toContain("LPF1-3");

    // Delete without a replacement.
    const dropped = await kb(home, ["tag", "delete", "d"]);
    expect(dropped.exit).toBe(0);
    expect(dropped.stdout).toContain("LPF1-3");

    // Delete with a replacement that does not exist yet creates it (rename).
    const renamed = await kb(home, [
      "tag",
      "delete",
      "c",
      "--replace-with",
      "fresh",
    ]);
    expect(renamed.exit).toBe(0);
    expect(renamed.stdout).toContain("LPF1-1");
    expect(renamed.stdout).toContain("LPF1-3");
    expect((await kb(home, ["tag", "list"])).stdout).toContain("fresh");

    // Unknown tag exits 14.
    const unknown = await kb(home, ["tag", "delete", "zz"]);
    expect(unknown.exit).toBe(14);
    expect(errOf(unknown).code).toBe("tag_not_found");

    // Replacement equal to the tag is invalid_input.
    const same = await kb(home, [
      "tag",
      "delete",
      "fresh",
      "--replace-with",
      "fresh",
    ]);
    expect(same.exit).toBe(2);
    expect(errOf(same).code).toBe("invalid_input");

    // A claimed ticket blocks the delete, listing the ticket and holder.
    const claimed = await kb(home, [
      "tag",
      "delete",
      "b",
      "--replace-with",
      "fresh",
    ]);
    expect(claimed.exit).toBe(23);
    expect(errOf(claimed).code).toBe("tag_in_use");
    expect(claimed.stderr).toContain("LPF1-2");
    expect(claimed.stderr).toContain("agent-a");

    // There is no flag to skip the claim guard.
    const force = await kb(home, ["tag", "delete", "b", "--force"]);
    expect(force.exit).toBe(2);
    expect(errOf(force).code).toBe("invalid_input");
    expect((await kb(home, ["tag", "list"])).stdout).toContain("b");

    // Rename and merge are not commands any more.
    const rename = await kb(home, ["tag", "rename", "b", "x"]);
    expect(rename.exit).toBe(2);
    expect(errOf(rename).code).toBe("invalid_input");
    const merge = await kb(home, ["tag", "merge", "b", "--into", "fresh"]);
    expect(merge.exit).toBe(2);
    expect(errOf(merge).code).toBe("invalid_input");
  } finally {
    home.restore();
  }
});
