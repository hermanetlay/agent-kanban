import { describe, expect, test } from "bun:test";
import { seedF1, seedMany } from "../../support/index.ts";
import { cliHome, errOf, json, kb } from "./helpers.ts";

describe("TC-CLI-029 paging flags", () => {
  const setup = async () => {
    const home = await cliHome(seedF1());
    await seedMany(120, { store: home });
    return home;
  };

  test("default is 50 rows, with remaining count and cursor on a terminal", async () => {
    const home = await setup();
    try {
      const j = json((await kb(home, ["ticket", "list", "--json"])).stdout);
      expect(j.tickets).toHaveLength(50);
      expect(j.next_cursor).toBeTruthy();
      const t = await kb(home, ["ticket", "list"], { tty: true });
      const last = t.stdout.trim().split("\n").at(-1) ?? "";
      expect(last).toMatch(/70/);
      expect(last).toContain(j.next_cursor);
    } finally {
      home.restore();
    }
  });

  test("--all prints everything and the cursor resumes at row 51", async () => {
    const home = await setup();
    try {
      const all = json(
        (await kb(home, ["ticket", "list", "--all", "--json"])).stdout,
      );
      expect(Array.isArray(all)).toBe(true);
      expect(all).toHaveLength(120);
      const first = json((await kb(home, ["ticket", "list", "--json"])).stdout);
      const next = json(
        (
          await kb(home, [
            "ticket",
            "list",
            "--cursor",
            first.next_cursor,
            "--json",
          ])
        ).stdout,
      );
      expect(next.tickets[0].id).toBe(all[50].id);
    } finally {
      home.restore();
    }
  });

  test("--all with a cursor prints everything after it", async () => {
    const home = await setup();
    try {
      const list = async (...flags: string[]) =>
        json((await kb(home, ["ticket", "list", "--json", ...flags])).stdout);
      const all = await list("--all");
      const { next_cursor } = await list();
      expect(await list("--all", "--cursor", next_cursor)).toEqual(
        all.slice(50),
      );
    } finally {
      home.restore();
    }
  });

  test.each(["0", "-1", "201"])(
    "invalid --limit %s is invalid_input",
    async (n) => {
      // OQ-13
      const home = await setup();
      try {
        const r = await kb(home, ["ticket", "list", "--limit", n]);
        expect(r.exit).toBe(2);
        expect(errOf(r).code).toBe("invalid_input");
      } finally {
        home.restore();
      }
    },
  );
});
