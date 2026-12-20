import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const sup = () => load("../../support/index.ts");

describe("TUI version check", () => {
  test.each([
    [0, "schema_outdated", 30],
    [2, "schema_too_new", 31],
  ])(
    "TC-VER-011 The TUI reports a schema mismatch (user_version %i)",
    async (v, code, exit) => {
      const { withTui, seedF2, rawSql, dbSnapshot } = await sup();
      const tui = await withTui(async () => {
        await seedF2();
        await rawSql(`PRAGMA user_version = ${v}`);
      });
      const before = await dbSnapshot();
      await tui.start();
      const state = tui.state();
      expect(state.status).toMatch(new RegExp(`\\b${v}\\b`));
      expect(state.status).toMatch(/\b1\b/);
      expect(tui.exitRequest()).toEqual({ code: exit, error: code });
      const calls: string[] = tui.calls().map((c: any) => c.operation);
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every((c) => c === "schemaStatus")).toBe(true);
      expect(await dbSnapshot()).toEqual(before);
    },
  );
});
