import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { tmpKbHome } from "../../support/index.ts";
import { errOf, kb } from "./helpers.ts";

describe("argument errors", () => {
  test("TC-CLI-002 argument errors do not touch the store", async () => {
    const home = await tmpKbHome();
    try {
      for (const args of [["nope"], ["ticket", "get"], ["board", "create"]]) {
        const r = await kb(home, args);
        expect(r.exit).toBe(2);
        expect(errOf(r).code).toBe("invalid_input");
        expect(existsSync(home.home)).toBe(false);
      }
      const help = await kb(home, ["--help"]);
      expect(help.exit).toBe(0);
    } finally {
      home.restore();
    }
  });
});
