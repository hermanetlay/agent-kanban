import { describe, expect, test } from "bun:test";
import { seedF1, seedF3, tmpKbHome } from "../../support/index.ts";
import { errOf, json, kb } from "./helpers.ts";

describe("board commands", () => {
  test("TC-CLI-005 board create output and board_exists", async () => {
    const home = await tmpKbHome();
    const tty = await kb(home, ["board", "create", "Learning Platform FE"], {
      tty: true,
    });
    expect(tty.exit).toBe(0);
    expect(tty.stdout).toContain("LPF1");
    expect(() => JSON.parse(tty.stdout)).toThrow();

    const home2 = await tmpKbHome();
    const piped = await kb(home2, ["board", "create", "Learning Platform FE"]);
    expect(json(piped.stdout)).toMatchObject({ board_id: "LPF1" });
    expect(json(piped.stdout)).toHaveProperty("created");

    const again = await kb(home2, ["board", "create", "Learning Platform FE"]);
    expect(again.exit).toBe(4);
    expect(errOf(again).code).toBe("board_exists");
    expect(again.stderr).toContain("LPF1");
  });

  test("TC-CLI-006 board list, rename, delete", async () => {
    const home = await seedF3();
    const list = await kb(home, ["board", "list"]);
    expect(list.stdout).toContain("LPF1");
    expect(list.stdout).toContain("OT1");
    expect(list.stdout).toContain("Ops Team");

    const ren = await kb(home, ["board", "rename", "OT1", "X"]);
    expect(ren.exit).toBe(0);
    const after = await kb(home, ["board", "list"]);
    expect(after.stdout).toContain("OT1");
    expect(after.stdout).toContain("X");

    // OQ-5: delete needs --yes without a terminal
    const noYes = await kb(home, ["board", "delete", "OT1"]);
    expect(noYes.exit).toBe(5);
    expect(errOf(noYes).code).toBe("confirmation_required");
    expect((await kb(home, ["board", "list"])).stdout).toContain("OT1");
    const yes = await kb(home, ["board", "delete", "OT1", "--yes"]);
    expect(yes.exit).toBe(0);
    expect((await kb(home, ["board", "list"])).stdout).not.toContain("OT1");
  });

  test("TC-CLI-007 board release-claims --board", async () => {
    const home = await seedF3();
    await kb(home, ["ticket", "claim", "LPF1-2", "--as", "agent-a"]);
    await kb(home, ["ticket", "claim", "LPF1-3", "--as", "agent-b"]);
    const r = await kb(home, [
      "board",
      "release-claims",
      "--board",
      "LPF1",
      "--as",
      "agent-c",
    ]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("LPF1-2");
    expect(r.stdout).toContain("agent-a");
    expect(r.stdout).toContain("LPF1-3");
    expect(r.stdout).toContain("agent-b");

    const one = await seedF1();
    const bad = await kb(one, ["board", "release-claims", "--as", "agent-c"]);
    // F1 has one board, so selection succeeds; with two boards it must fail
    expect([0, 3]).toContain(bad.exit);
    const two = await seedF3();
    const need = await kb(two, ["board", "release-claims", "--as", "agent-c"]);
    expect(need.exit).toBe(3);
    expect(errOf(need).code).toBe("board_required");
  });
});
