import { describe, expect, test } from "bun:test";
import {
  errorCases,
  exitCodes,
  otherExits,
  runCli,
  seedF3,
} from "../../support/index.ts";
import { cliHome, errOf, kb } from "./helpers.ts";

const mac = process.platform === "darwin";

describe("CLI errors", () => {
  test("TC-CLI-027 errors go to stderr only", async () => {
    const home = await cliHome(seedF3());
    try {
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
    } finally {
      home.restore();
    }
  });

  // TC-CLI-028: errors.md §1 local v1 codes, plus unexpected (1).
  // The exit numbers come from the shared table in test/support/errors.ts.
  const cliCodes = [
    "invalid_input",
    "board_required",
    "board_exists",
    "confirmation_required",
    "board_not_found",
    "ticket_not_found",
    "already_claimed",
    "not_claim_holder",
    "tag_in_use",
    "ticket_changed",
    "schema_outdated",
    "schema_too_new",
    "db_busy",
    "db_corrupt",
    "sqlite_unsupported",
  ] as const;
  const cases: [string, number][] = [
    ...cliCodes.map((code): [string, number] => [code, exitCodes[code]]),
    ["unexpected", otherExits.unexpected],
  ];

  for (const [code, exit] of cases) {
    // Linux uses Bun's built-in SQLite and ignores KB_SQLITE_LIB (RFC-0002 §7).
    const skipped = code === "sqlite_unsupported" && !mac;
    test.skipIf(skipped)(`TC-CLI-028 ${code} exits ${exit}`, async () => {
      const c = await errorCases(code);
      try {
        const r = await runCli(c.args, {
          home: c.home,
          env: c.env,
          client: c.client,
          tty: false,
        });
        expect(r.exit).toBe(exit);
        if (code === "unexpected") expect(r.stderr).not.toMatch(/"code"/);
        else expect(errOf(r).code).toBe(code);
      } finally {
        await c.cleanup?.();
        await c.home.restore?.();
      }
    });
  }
});
