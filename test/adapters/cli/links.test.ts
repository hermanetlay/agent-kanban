import { expect, test } from "bun:test";
import { seedF3 } from "../../support/index.ts";
import { cliHome, errOf, kb } from "./helpers.ts";

test("TC-CLI-033 links from the CLI", async () => {
  const home = await cliHome(seedF3());
  try {
    const ok = await kb(home, [
      "ticket",
      "link",
      "LPF1-2",
      "depends-on",
      "LPF1-1",
    ]);
    expect(ok.exit).toBe(0);
    const cyc = await kb(home, [
      "ticket",
      "link",
      "LPF1-1",
      "depends-on",
      "LPF1-2",
    ]);
    expect(cyc.exit).toBe(22);
    expect(errOf(cyc).code).toBe("cycle_detected");
    expect(errOf(cyc)).toHaveProperty("path");
    const cross = await kb(home, [
      "ticket",
      "link",
      "LPF1-1",
      "depends-on",
      "OT1-1",
    ]);
    expect(cross.exit).toBe(2);
    expect(errOf(cross).code).toBe("invalid_input");
  } finally {
    home.restore();
  }
});
