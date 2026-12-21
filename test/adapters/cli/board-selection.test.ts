import { describe, expect, test } from "bun:test";
import { seedF1, seedF3 } from "../../support/index.ts";
import { cliHome, errOf, kb } from "./helpers.ts";

describe("board selection", () => {
  test("TC-CLI-008 flag, environment, only board", async () => {
    const f3 = await cliHome(seedF3());
    const f1 = await cliHome(seedF1());
    try {
      // flag wins over KB_BOARD (OQ-3 / RFC-0005 §3)
      const flag = await kb(f3, ["ticket", "list", "--board", "LPF1"], {
        env: { KB_BOARD: "OT1" },
      });
      expect(flag.exit).toBe(0);
      expect(flag.stdout).toContain("LPF1");
      expect(flag.stdout).not.toContain("OT1-");

      const env = await kb(f3, ["ticket", "list"], {
        env: { KB_BOARD: "OT1" },
      });
      expect(env.exit).toBe(0);
      expect(env.stdout).toContain("OT1");

      // F1 has no tickets, so an empty list names no board; create one to see the board used.
      const only = await kb(f1, ["ticket", "create", "--title", "x"]);
      expect(only.exit).toBe(0);
      expect(only.stdout).toContain("LPF1");

      const none = await kb(f3, ["ticket", "list"]);
      expect(none.exit).toBe(3);
      expect(errOf(none).code).toBe("board_required");
      expect(errOf(none).boards.map((b: { id: string }) => b.id)).toEqual(
        expect.arrayContaining(["LPF1", "OT1"]),
      );

      const unknownId = await kb(f3, ["ticket", "list", "--board", "ZZZ9"]);
      expect(unknownId.exit).toBe(10);
      expect(errOf(unknownId).code).toBe("board_not_found");

      // a board name is not an ID (even if it exists)
      const unknownName = await kb(f3, [
        "ticket",
        "list",
        "--board",
        "Learning Platform FE",
      ]);
      expect(unknownName.exit).toBe(10);
      expect(errOf(unknownName).code).toBe("board_not_found");
    } finally {
      f1.restore();
      f3.restore();
    }
  });

  test("TC-CLI-038 a name that looks like an ID, and IDs in lowercase", async () => {
    const f3 = await cliHome(seedF3());
    try {
      // OQ-3
      const t = await kb(f3, ["ticket", "get", "lpf1-1"]);
      expect(t.exit).toBe(0);
      expect(t.stdout).toContain("LPF1-1");
      const b = await kb(f3, ["ticket", "list", "--board", "lpf1"]);
      expect(b.exit).toBe(0);
      expect(b.stdout).toContain("LPF1");
    } finally {
      f3.restore();
    }
  });
});
