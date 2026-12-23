import { describe, expect, test } from "bun:test";
import { seedF1, seedF3, tmpKbHome } from "../../support/index.ts";
import { cliHome, errOf, json, kb } from "./helpers.ts";

describe("board commands", () => {
  test("TC-CLI-005 board create output and board_exists", async () => {
    const home = await tmpKbHome();
    try {
      const tty = await kb(home, ["board", "create", "Learning Platform FE"], {
        tty: true,
      });
      expect(tty.exit).toBe(0);
      expect(tty.stdout).toContain("LPF1");
      expect(() => JSON.parse(tty.stdout)).toThrow();
    } finally {
      home.restore();
    }

    const home2 = await tmpKbHome();
    try {
      const piped = await kb(home2, [
        "board",
        "create",
        "Learning Platform FE",
      ]);
      expect(json(piped.stdout)).toMatchObject({ board_id: "LPF1" });
      expect(json(piped.stdout)).toHaveProperty("created");

      const again = await kb(home2, [
        "board",
        "create",
        "Learning Platform FE",
      ]);
      expect(again.exit).toBe(4);
      expect(errOf(again).code).toBe("board_exists");
      expect(again.stderr).toContain("LPF1");
    } finally {
      home2.restore();
    }
  });

  test("TC-CLI-006 board list, rename, delete", async () => {
    const home = await cliHome(seedF3());
    try {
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
    } finally {
      home.restore();
    }
  });

  test("board delete asks on a terminal, but not with --json", async () => {
    const home = await cliHome(seedF3());
    try {
      const args = ["board", "delete", "OT1"];
      const asJson = await kb(home, [...args, "--json"], {
        tty: true,
        stdin: "y\n",
      });
      expect(asJson.exit).toBe(5);
      expect(asJson.stdout).toBe("");
      expect(errOf(asJson)).toMatchObject({
        code: "confirmation_required",
        command: "kb board delete OT1 --yes",
      });
      const no = await kb(home, args, { tty: true, stdin: "n\n" });
      expect(no.stdout).toContain("Cancelled.");
      expect((await kb(home, ["board", "list"])).stdout).toContain("OT1");
      const yes = await kb(home, args, { tty: true, stdin: "y\n" });
      expect(yes.stdout).toContain("Deleted OT1");
      expect((await kb(home, ["board", "list"])).stdout).not.toContain("OT1");
    } finally {
      home.restore();
    }
  });

  test("TC-CLI-007 board release-claims --board", async () => {
    const home = await cliHome(seedF3());
    try {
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
      // output is piped, so JSON; assert exact ticket->holder pairs and a time per entry
      const released = json(r.stdout);
      const arr = Array.isArray(released)
        ? released
        : (released.released ?? released.claims ?? released.items ?? []);
      expect(arr).toHaveLength(2);
      const byTicket = new Map(
        arr.map((e: Record<string, unknown>) => [
          e.ticket_id ?? e.ticketId ?? e.ticket ?? e.id,
          e,
        ]),
      );
      const e2 = byTicket.get("LPF1-2");
      const e3 = byTicket.get("LPF1-3");
      expect(e2).toBeDefined();
      expect(e3).toBeDefined();
      expect(
        e2.holder ?? e2.previous_holder ?? e2.previousHolder ?? e2.agent,
      ).toBe("agent-a");
      expect(
        e3.holder ?? e3.previous_holder ?? e3.previousHolder ?? e3.agent,
      ).toBe("agent-b");
      const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
      const timeOf = (e: Record<string, unknown>) =>
        e.released_at ?? e.releasedAt ?? e.time ?? e.timestamp ?? e.at;
      expect(String(timeOf(e2))).toMatch(iso);
      expect(String(timeOf(e3))).toMatch(iso);

      // OQ-11 (decided 2026-12-18): board is required even with one board
      const one = await cliHome(seedF1());
      try {
        const bad = await kb(one, [
          "board",
          "release-claims",
          "--as",
          "agent-c",
        ]);
        expect(bad.exit).toBe(3);
        expect(errOf(bad).code).toBe("board_required");
      } finally {
        one.restore();
      }
      const two = await cliHome(seedF3());
      try {
        const need = await kb(two, [
          "board",
          "release-claims",
          "--as",
          "agent-c",
        ]);
        expect(need.exit).toBe(3);
        expect(errOf(need).code).toBe("board_required");
      } finally {
        two.restore();
      }
    } finally {
      home.restore();
    }
  });
});
