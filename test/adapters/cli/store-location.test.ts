import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpKbHome } from "../../support/index.ts";
import { tmpDirTracked } from "../../support/tmp.ts";
import { kb } from "./helpers.ts";

test("TC-CLI-001 first command creates the store", async () => {
  const home = await tmpKbHome();
  try {
    const cwd = process.cwd();
    // `undefined` removes the variable from the env passed to `runCli`.
    const clean = { KB_HOME: undefined, XDG_DATA_HOME: undefined };

    const a = join(tmpDirTracked("kb-a-"), "store");
    expect(
      (
        await kb(home, ["board", "create", "Learning Platform FE"], {
          env: { ...clean, KB_HOME: a },
        })
      ).exit,
    ).toBe(0);
    expect(existsSync(join(a, "kb.sqlite"))).toBe(true);

    const x = tmpDirTracked("kb-x-");
    expect(
      (
        await kb(home, ["board", "create", "Learning Platform FE"], {
          env: { ...clean, XDG_DATA_HOME: x },
        })
      ).exit,
    ).toBe(0);
    expect(existsSync(join(x, "kb", "kb.sqlite"))).toBe(true);

    const h = tmpDirTracked("kb-h-");
    expect(
      (
        await kb(home, ["board", "create", "Learning Platform FE"], {
          env: { ...clean, HOME: h },
        })
      ).exit,
    ).toBe(0);
    expect(existsSync(join(h, ".local", "share", "kb", "kb.sqlite"))).toBe(
      true,
    );

    expect(existsSync(join(cwd, ".kanban"))).toBe(false);
  } finally {
    home.restore();
  }
});
