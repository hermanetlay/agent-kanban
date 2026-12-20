import { expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { cliHome, kb } from "./helpers.ts";

const VALID = "---\ntitle: From stdin\ncolumn: todo\n---\nbody text\n";

test("TC-CLI-035 stdin is only read when asked", async () => {
  const home = await cliHome(seedF2());
  try {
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
    });
    const without = await kb(home, ["ticket", "list"]);
    expect(withIn.stdout).toBe(without.stdout);
    expect(reads).toBe(0);

    // Positive control: `--from -` does read stdin, so a wired spy must see reads.
    let bodyReads = 0;
    let sent = false;
    const bodySpy = {
      read: () => {
        bodyReads++;
        if (sent) return null;
        sent = true;
        return VALID;
      },
    };
    const created = await kb(home, ["ticket", "create", "--from", "-"], {
      stdinSpy: bodySpy,
    });
    expect(created.exit).toBe(0);
    expect(bodyReads).toBeGreaterThan(0);
  } finally {
    home.restore();
  }
});
