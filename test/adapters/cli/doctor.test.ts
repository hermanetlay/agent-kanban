import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { cliHome, kb, rawSqlAt } from "./helpers.ts";

test("TC-CLI-030 doctor output and exit codes", async () => {
  const home = await cliHome(seedF2());
  try {
    expect((await kb(home, ["doctor"])).exit).toBe(0);
    await rawSqlAt(
      home,
      "DELETE FROM ticket_bodies WHERE ticket_id = (SELECT id FROM tickets LIMIT 1)",
    );
    const bad = await kb(home, ["doctor"]);
    expect(bad.exit).toBe(60);
    expect((await kb(home, ["doctor", "--fix"])).exit).toBe(0);
    expect((await kb(home, ["doctor"])).exit).toBe(0);
  } finally {
    home.restore();
  }
});
