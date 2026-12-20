import { describe, expect, test } from "bun:test";
import { seedF1, seedF2, snapshot } from "../../support/index.ts";
import { errOf, json, kb } from "./helpers.ts";

describe("ticket commands", () => {
  test("TC-CLI-012 ticket create with flags", async () => {
    const home = await seedF2();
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
      "depends-on:LPF1-1",
    ]);
    expect(r.exit).toBe(0);
    const id = json(r.stdout).id ?? json(r.stdout).ticket?.id;
    const g = json((await kb(home, ["ticket", "get", id])).stdout);
    const t = g.ticket ?? g;
    expect(t.title).toBe("New one");
    expect(t.body).toBe("Some body");
    expect(t.column).toBe("todo");
    expect(t.tags).toEqual(["a", "b"]);
    expect(JSON.stringify(g)).toMatch(/depends-on/);
    expect(JSON.stringify(g)).toContain("LPF1-1");
  });

  test("TC-CLI-014 the ten ticket commands", async () => {
    const home = await seedF2();
    const cmds: string[][] = [
      ["ticket", "list"],
      ["ticket", "get", "LPF1-1"],
      ["ticket", "update", "LPF1-1", "--title", "Renamed"],
      ["ticket", "move", "LPF1-1", "--column", "todo"],
      ["ticket", "comment", "LPF1-1", "hello"],
      ["ticket", "history", "LPF1-1"],
      ["ticket", "stale"],
      ["ticket", "export", "LPF1-1"],
      ["ticket", "archive", "LPF1-4"],
      ["ticket", "next", "--as", "agent-a"],
    ];
    for (const c of cmds) {
      const t = await kb(home, c, { tty: true });
      const p = await kb(home, c, { tty: false });
      expect(t.exit).toBe(0);
      expect(p.exit).toBe(0);
      expect(t.stdout.length).toBeGreaterThan(0);
    }
    const stale = await kb(home, ["ticket", "stale"]);
    const listStale = await kb(home, ["ticket", "list", "--stale"]);
    expect(stale.stdout).toBe(listStale.stdout);
  });

  test("TC-CLI-015 archive and purge are separate commands", async () => {
    const home = await seedF2();
    const first = await kb(home, ["ticket", "archive", "LPF1-2"]);
    expect(first.exit).toBe(0);
    const afterFirst = await snapshot();
    expect((await kb(home, ["ticket", "archive", "LPF1-2"])).exit).toBe(0);
    expect(await snapshot()).toEqual(afterFirst);
    expect((await kb(home, ["ticket", "list"])).stdout).not.toContain("LPF1-2");

    expect((await kb(home, ["ticket", "purge", "LPF1-2", "--yes"])).exit).toBe(
      0,
    );
    expect((await kb(home, ["ticket", "get", "LPF1-2"])).exit).toBe(11);

    const before = await snapshot();
    const r = await kb(home, ["ticket", "archive", "LPF1-3", "--purge"]);
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(await snapshot()).toEqual(before);
  });

  test("TC-CLI-018 ticket next output", async () => {
    const r = await kb(await seedF2(), [
      "ticket",
      "next",
      "--as",
      "a",
      "--json",
    ]);
    expect(r.exit).toBe(0);
    const v = json(r.stdout);
    expect((v.ticket ?? v).id).toBe("LPF1-1");

    const empty = await kb(await seedF1(), [
      "ticket",
      "next",
      "--as",
      "a",
      "--json",
    ]);
    expect(empty.exit).toBe(0);
    expect(empty.stdout.trim()).toBe("null");
  });
});
