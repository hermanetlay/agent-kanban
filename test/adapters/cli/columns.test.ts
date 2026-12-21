import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { cliHome, errOf, json, kb, storeSnapshot } from "./helpers.ts";

test("TC-CLI-010 column commands", async () => {
  const home = await cliHome(seedF2());
  try {
    const list = async () => (await kb(home, ["column", "list"])).stdout;
    expect(await list()).toContain("todo");

    expect((await kb(home, ["column", "add", "triage"])).exit).toBe(0);
    expect(await list()).toContain("triage");
    expect((await kb(home, ["column", "rename", "triage", "qa"])).exit).toBe(0);
    const l = await list();
    expect(l).toContain("qa");
    expect(l).not.toContain("Triage");

    // reorder: move qa to the front and assert the changed order
    const ro = await kb(home, [
      "column",
      "reorder",
      "triage",
      "--position",
      "0",
    ]);
    expect(ro.exit).toBe(0);
    const reordered = await list();
    expect(reordered.indexOf("qa")).toBeLessThan(reordered.indexOf("backlog"));

    // set-flags: mark auto_release and assert the flag changed
    const sf = await kb(home, [
      "column",
      "set-flags",
      "triage",
      "--auto-release",
      "true",
    ]);
    expect(sf.exit).toBe(0);
    const flagsOut = await kb(home, ["column", "list", "--json"]);
    expect(flagsOut.exit).toBe(0);
    const cols = json(flagsOut.stdout);
    const arr = Array.isArray(cols) ? cols : (cols.columns ?? cols.items ?? []);
    const qa = arr.find((c: Record<string, unknown>) => c.id === "triage");
    expect(qa?.auto_release ?? qa?.autoRelease).toBe(true);

    // todo holds LPF1-2 and LPF1-3: removal needs a target
    const before = await storeSnapshot(home);
    const r = await kb(home, ["column", "remove", "todo"]);
    expect(r.exit).toBe(25);
    expect(errOf(r).code).toBe("column_not_empty");
    expect(await storeSnapshot(home)).toEqual(before);

    const m = await kb(home, [
      "column",
      "remove",
      "todo",
      "--move-to",
      "backlog",
    ]);
    expect(m.exit).toBe(0);
    expect(await list()).not.toContain("todo");
    const t = await kb(home, ["ticket", "get", "LPF1-2"]);
    expect(t.stdout).toContain("backlog");

    // an empty column removes without a target
    expect((await kb(home, ["column", "remove", "triage"])).exit).toBe(0);
  } finally {
    home.restore();
  }
});
