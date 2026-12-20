import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { seedF3, seedHome, tmpKbHome, withMcp } from "../../support/index.ts";

test("TC-MCP-020 column tools", async () => {
  const home = tmpKbHome();
  try {
    await seedHome(home, seedF3());
    await withMcp({ home, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
      const names = (await mcp.listTools()).map((t) => t.name);
      expect(names).not.toContain("remove_column");

      for (const board of [undefined, "LPF1"]) {
        const b = board ? { board } : {};
        const suffix = board ? "-x" : "";
        const add = await mcp.callTool("add_column", {
          ...b,
          name: `qa${suffix}`,
        });
        expect(add.isError).toBeFalsy();
        const ren = await mcp.callTool("rename_column", {
          ...b,
          column: `qa${suffix}`,
          name: `qa2${suffix}`,
        });
        expect(ren.isError).toBeFalsy();
        const ord = await mcp.callTool("reorder_column", {
          ...b,
          column: `qa2${suffix}`,
          position: 1,
        });
        expect(ord.isError).toBeFalsy();
        const fl = await mcp.callTool("set_column_flags", {
          ...b,
          column: `qa2${suffix}`,
          auto_release: true,
        });
        expect(fl.isError).toBeFalsy();
      }

      const columns = (board: string) => {
        const db = new Database(home.file, { readonly: true });
        try {
          return db
            .query(
              "select id, name, position, auto_release from columns where board_id = ? order by position",
            )
            .all(board) as {
            id: string;
            name: string;
            position: number;
            auto_release: number;
          }[];
        } finally {
          db.close();
        }
      };

      const lpf = columns("LPF1");
      const lpfNames = lpf.map((c) => c.name);
      expect(lpfNames).toContain("qa2");
      expect(lpfNames).toContain("qa2-x");
      expect(lpf.find((c) => c.name === "qa2")?.auto_release).toBe(1);
      expect(lpf.find((c) => c.name === "qa2-x")?.auto_release).toBe(1);
      expect(columns("OT1").map((c) => c.name)).not.toContain("qa2");
    });
  } finally {
    home.restore();
  }
});
