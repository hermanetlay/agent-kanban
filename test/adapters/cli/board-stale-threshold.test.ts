import { expect, test } from "bun:test";
import { seedF1 } from "../../support/index.ts";
import {
  cliHome,
  errOf,
  type Home,
  json,
  kb,
  type Out,
  rawSqlAt,
} from "./helpers.ts";

/** Backdates the claim by 11 minutes on the store's own file (real clock: runCli has no clock hook). */
const ageClaim = async (
  home: Home,
  ticketId: string,
  minutes: number,
): Promise<void> => {
  const claimedAt = new Date(Date.now() - minutes * 60_000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
  await rawSqlAt(home, "update claims set claimed_at = ? where ticket_id = ?", [
    claimedAt,
    ticketId,
  ]);
};

const staleIds = (r: Out): string[] => {
  const v = json(r.stdout);
  const rows = (Array.isArray(v) ? v : (v.tickets ?? [])) as Array<{
    id?: string;
    ticket_id?: string;
  }>;
  return rows.map((t) => t.id ?? t.ticket_id ?? "");
};

test("TC-CLI-041 board set-stale-threshold", async () => {
  const home = await cliHome(seedF1());
  try {
    expect(
      (await kb(home, ["ticket", "create", "--title", "t", "--column", "todo"]))
        .exit,
    ).toBe(0);
    expect(
      (await kb(home, ["ticket", "claim", "LPF1-1", "--as", "a"])).exit,
    ).toBe(0);
    await ageClaim(home, "LPF1-1", 11);

    // Default threshold is 30 minutes: an 11-minute-old claim is not stale yet.
    expect(
      staleIds(await kb(home, ["ticket", "stale", "--board", "LPF1"])),
    ).not.toContain("LPF1-1");

    const set = await kb(home, ["board", "set-stale-threshold", "LPF1", "10"]);
    expect(set.exit).toBe(0);
    expect(json(set.stdout)).toMatchObject({ stale_threshold_minutes: 10 });
    expect(
      staleIds(await kb(home, ["ticket", "stale", "--board", "LPF1"])),
    ).toContain("LPF1-1");

    const zero = await kb(home, ["board", "set-stale-threshold", "LPF1", "0"]); // OQ-36
    expect(zero.exit).toBe(2);
    expect(errOf(zero).code).toBe("invalid_input");
    const abc = await kb(home, ["board", "set-stale-threshold", "LPF1", "abc"]);
    expect(errOf(abc).code).toBe("invalid_input");
    const nob = await kb(home, ["board", "set-stale-threshold", "ZZZ9", "10"]);
    expect(nob.exit).toBe(10);
    expect(errOf(nob).code).toBe("board_not_found");
    // "the MCP tool list has no such tool" is asserted in the MCP group (TC-MCP).
  } finally {
    home.restore();
  }
});
