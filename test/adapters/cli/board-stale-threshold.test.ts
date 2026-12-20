import { expect, test } from "bun:test";
import { seedF1, T0, withClock } from "../../support/index.ts";
import { errOf, json, kb } from "./helpers.ts";

test("TC-CLI-041 board set-stale-threshold", async () => {
  await withClock(T0)(async (clock: any) => {
    const home = await seedF1();
    await kb(home, ["ticket", "create", "--title", "t", "--column", "todo"]);
    await kb(home, ["ticket", "claim", "LPF1-1", "--as", "a"]);
    await clock.adjust("11 minutes");

    const set = await kb(home, ["board", "set-stale-threshold", "LPF1", "10"]);
    expect(set.exit).toBe(0);
    const stale = json(
      (await kb(home, ["ticket", "stale", "--board", "LPF1"])).stdout,
    );
    expect(JSON.stringify(stale)).toContain("LPF1-1");

    const zero = await kb(home, ["board", "set-stale-threshold", "LPF1", "0"]); // OQ-36
    expect(zero.exit).toBe(2);
    expect(errOf(zero).code).toBe("invalid_input");
    const abc = await kb(home, ["board", "set-stale-threshold", "LPF1", "abc"]);
    expect(errOf(abc).code).toBe("invalid_input");
    const nob = await kb(home, ["board", "set-stale-threshold", "ZZZ9", "10"]);
    expect(nob.exit).toBe(10);
    expect(errOf(nob).code).toBe("board_not_found");
    // "the MCP tool list has no such tool" is asserted in the MCP group (TC-MCP).
  });
});
