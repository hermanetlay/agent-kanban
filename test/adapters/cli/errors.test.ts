import { describe, expect, test } from "bun:test";
import { errorCases, seedF3 } from "../../support/index.ts";
import { errOf, kb } from "./helpers.ts";

describe("CLI errors", () => {
  test("TC-CLI-027 errors go to stderr only", async () => {
    const home = await seedF3();
    const tty = await kb(home, ["ticket", "list"], { tty: true });
    const piped = await kb(home, ["ticket", "list"], { tty: false });
    expect(tty.stdout).toBe("");
    expect(piped.stdout).toBe("");
    expect(tty.exit).toBe(3);
    expect(piped.exit).toBe(3);
    expect(tty.stderr).toContain("LPF1");
    expect(tty.stderr).toContain("OT1");
    const e = errOf(piped);
    expect(e.code).toBe("board_required");
    expect(e).toHaveProperty("message");
    expect(e).toHaveProperty("boards");
  });

  // errors.md §1; the accepted §2 codes are asserted in the tests that raise them.
  const exits: Record<string, number> = {
    invalid_input: 2,
    board_required: 3,
    board_exists: 4,
    confirmation_required: 5,
    board_not_found: 10,
    ticket_not_found: 11,
    already_claimed: 20,
    not_claim_holder: 21,
    cycle_detected: 22,
    tag_in_use: 23,
    ticket_changed: 24,
    schema_outdated: 30,
    schema_too_new: 31,
    db_busy: 32,
    db_corrupt: 33,
    sqlite_unsupported: 34,
    unexpected: 1,
  };

  test.each(Object.entries(exits))(
    "TC-CLI-028 %s exits %i",
    async (code, exit) => {
      const c = await errorCases(code);
      const r = await kb(c.home, c.args, { env: c.env });
      expect(r.exit).toBe(exit);
      if (code !== "unexpected") expect(errOf(r).code).toBe(code);
    },
  );
});
