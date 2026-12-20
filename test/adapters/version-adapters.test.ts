import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const sup = () => load("../support/index.ts");

describe("version check in the adapters", () => {
  test("TC-VER-008 The CLI and MCP report it", async () => {
    const { withCore, seedF2, rawSql, dbSnapshot, runCli, withMcp } =
      await sup();
    await withCore(async () => {
      await seedF2();
      await rawSql("PRAGMA user_version = 0");
      const before = await dbSnapshot();
      const cli = await runCli(["board", "list"], { tty: false });
      expect(cli.exit).toBe(30);
      expect(JSON.parse(cli.stderr).code).toBe("schema_outdated");
      await withMcp({}, async (mcp: any) => {
        const res = await mcp.callTool({
          name: "list_tickets",
          arguments: { board: "LPF1" },
        });
        expect(res.isError).toBe(true);
        expect(JSON.stringify(res.content)).toContain("schema_outdated");
      });
      expect(await dbSnapshot()).toEqual(before);
    });
  });
});
