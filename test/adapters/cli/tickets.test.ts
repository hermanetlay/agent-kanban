import { describe, expect, test } from "bun:test";
import { seedF1, seedF2 } from "../../support/index.ts";
import { cliHome, errOf, json, kb, storeSnapshot } from "./helpers.ts";

describe("ticket commands", () => {
  test("TC-CLI-012 ticket create with flags", async () => {
    const home = await cliHome(seedF2());
    try {
      const r = await kb(home, [
        "ticket",
        "create",
        "--title",
        "New one",
        "--body",
        "Some body",
        "--column",
        "todo",
        "--tag",
        "a",
        "--tag",
        "b",
        "--link",
        "is-blocked-by:LPF1-1", // RFC-0005 §2: --link <type>:<target-id>
      ]);
      expect(r.exit).toBe(0);
      const id = json(r.stdout).id ?? json(r.stdout).ticket?.id;
      const g = json((await kb(home, ["ticket", "get", id])).stdout);
      const t = g.ticket ?? g;
      expect(t.title).toBe("New one");
      expect(t.body).toBe("Some body");
      expect(t.column).toBe("todo");
      expect(t.tags).toEqual(["a", "b"]);
      expect(JSON.stringify(g)).toMatch(/is-blocked-by/);
      expect(JSON.stringify(g)).toContain("LPF1-1");
    } finally {
      home.restore();
    }
  });

  test("TC-CLI-014 the ten ticket commands", async () => {
    const home = await cliHome(seedF2());
    try {
      // claim first so history has an entry to compare
      const claim = await kb(home, [
        "ticket",
        "claim",
        "LPF1-1",
        "--as",
        "agent-a",
      ]);
      expect(claim.exit).toBe(0);

      const cmds: string[][] = [
        ["ticket", "list"],
        ["ticket", "get", "LPF1-1"],
        ["ticket", "update", "LPF1-1", "--title", "Renamed"],
        ["ticket", "move", "LPF1-1", "--column", "todo"],
        ["ticket", "link", "LPF1-3", "is-blocked-by", "LPF1-1"],
        ["ticket", "unlink", "LPF1-3", "is-blocked-by", "LPF1-1"],
        ["ticket", "archive", "LPF1-4"],
        ["ticket", "history", "LPF1-1"],
        ["ticket", "stale"],
      ];
      for (const c of cmds) {
        // unlink twice would fail the second time: relink before each run
        const relink = async () => {
          if (c[1] === "unlink")
            await kb(home, ["ticket", "link", ...c.slice(2)]);
        };
        await relink();
        const t = await kb(home, c, { tty: true });
        await relink();
        const p = await kb(home, c, { tty: false });
        expect(t.exit).toBe(0);
        expect(p.exit).toBe(0);
        expect(t.stdout.length).toBeGreaterThan(0);
      }

      const stale = await kb(home, ["ticket", "stale"]);
      const listStale = await kb(home, ["ticket", "list", "--stale"]);
      expect(stale.stdout).toBe(listStale.stdout);

      // history equals getClaimHistory (RFC-0005 §2 / TC-CLI-014)
      // TODO: compare with getClaimHistory (client-vs-CLI deep-equal) once the CLI harness
      // exposes a client on the same store (C-H1/C-M25).
      const history = await kb(home, ["ticket", "history", "LPF1-1", "--json"]);
      expect(history.exit).toBe(0);
      const h = json(history.stdout);
      const entries = Array.isArray(h) ? h : (h.entries ?? h.history ?? []);
      expect(entries.length).toBeGreaterThan(0);
      // the claim we made is present: a claim by agent-a for LPF1-1 (ticket_id per RFC-0002 §3)
      const claimEntry = entries.find((e: Record<string, unknown>) => {
        const holder =
          e.holder ?? e.by ?? e.agent ?? e.claimed_by ?? e.claimedBy;
        const ticket =
          e.ticket_id ?? e.ticketId ?? e.ticket ?? e.id ?? e.ticketID;
        const isClaimByA = holder === "agent-a";
        const isForTicket = ticket === "LPF1-1";
        return isClaimByA && isForTicket;
      });
      expect(claimEntry).toBeDefined();
      const action = claimEntry.action ?? claimEntry.type ?? claimEntry.event;
      if (action !== undefined) expect(String(action)).toMatch(/claim/i);
    } finally {
      home.restore();
    }
  });

  test("TC-CLI-015 archive and purge are separate commands", async () => {
    const home = await cliHome(seedF2());
    try {
      const first = await kb(home, ["ticket", "archive", "LPF1-2"]);
      expect(first.exit).toBe(0);
      const afterFirst = await storeSnapshot(home);
      expect((await kb(home, ["ticket", "archive", "LPF1-2"])).exit).toBe(0);
      expect(await storeSnapshot(home)).toEqual(afterFirst);
      expect((await kb(home, ["ticket", "list"])).stdout).not.toContain(
        "LPF1-2",
      );

      expect(
        (await kb(home, ["ticket", "purge", "LPF1-2", "--yes"])).exit,
      ).toBe(0);
      expect((await kb(home, ["ticket", "get", "LPF1-2"])).exit).toBe(11);

      const before = await storeSnapshot(home);
      const r = await kb(home, ["ticket", "archive", "LPF1-3", "--purge"]);
      expect(r.exit).toBe(2);
      expect(errOf(r).code).toBe("invalid_input");
      expect(await storeSnapshot(home)).toEqual(before);
    } finally {
      home.restore();
    }
  });

  test("TC-CLI-018 ticket list with link filters", async () => {
    const f2 = await cliHome(seedF2());
    try {
      for (const l of [
        ["LPF1-1", "blocks", "LPF1-2"],
        ["LPF1-4", "blocks", "LPF1-3"],
      ])
        expect((await kb(f2, ["ticket", "link", ...l])).exit).toBe(0);
      const ids = async (...flags: string[]) => {
        const r = await kb(f2, ["ticket", "list", "--json", ...flags]);
        expect(r.exit).toBe(0);
        return json(r.stdout).tickets.map((t: { id: string }) => t.id);
      };
      expect(
        await ids("--has-link", "blocks", "--no-link", "is-blocked-by"),
      ).toEqual(["LPF1-1", "LPF1-4"]);
      expect(
        await ids("--has-link", "blocks", "--has-link", "is-blocked-by"),
      ).toEqual([]);
      const nope = await kb(f2, ["ticket", "list", "--has-link", "nope"]);
      expect(nope.exit).toBe(13);
      expect(errOf(nope).code).toBe("reltype_not_found");
      // `ticket next` was cut (OQ-58): it is an unknown command
      expect((await kb(f2, ["ticket", "next", "--json"])).exit).toBe(2);
    } finally {
      f2.restore();
    }
    const f1 = await cliHome(seedF1());
    try {
      const r = await kb(f1, [
        "ticket",
        "list",
        "--has-link",
        "blocks",
        "--json",
      ]);
      expect(r.exit).toBe(0);
      expect(json(r.stdout).tickets).toEqual([]);
    } finally {
      f1.restore();
    }
  });
});
