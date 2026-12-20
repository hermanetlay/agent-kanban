import { expect, test } from "bun:test";
import { seedF3 } from "../../support/index.ts";
import { cliHome, errOf, kb } from "./helpers.ts";

test("TC-CLI-033 links from the CLI", async () => {
  const home = await cliHome(seedF3());
  try {
    const ok = await kb(home, [
      "ticket",
      "link",
      "LPF1-3",
      "is-blocked-by",
      "LPF1-1",
    ]);
    expect(ok.exit).toBe(0);
    // The reverse direction forms a loop and succeeds: there is no cycle check.
    const loop = await kb(home, [
      "ticket",
      "link",
      "LPF1-3",
      "blocks",
      "LPF1-1",
    ]);
    expect(loop.exit).toBe(0);
    const self = await kb(home, [
      "ticket",
      "link",
      "LPF1-2",
      "blocks",
      "LPF1-2",
    ]);
    expect(self.exit).toBe(2);
    expect(errOf(self).code).toBe("invalid_input");
    const archived = await kb(home, ["ticket", "archive", "LPF1-4"]);
    expect(archived.exit).toBe(0);
    const toArchived = await kb(home, [
      "ticket",
      "link",
      "LPF1-4",
      "blocks",
      "LPF1-2",
    ]);
    expect(toArchived.exit).toBe(2);
    expect(errOf(toArchived).code).toBe("invalid_input");
    const cross = await kb(home, [
      "ticket",
      "link",
      "LPF1-1",
      "blocks",
      "OT1-1",
    ]);
    expect(cross.exit).toBe(2);
    expect(errOf(cross).code).toBe("invalid_input");
  } finally {
    home.restore();
  }
});
