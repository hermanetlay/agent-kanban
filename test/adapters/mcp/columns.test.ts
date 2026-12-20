import { expect, test } from "bun:test";
import { seedF3, withMcp } from "../../support/index.ts";

test("TC-MCP-020 column tools", async () => {
  const store = await seedF3();
  await withMcp({ store, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
    const names = (await mcp.listTools()).map((t) => t.name);
    expect(names).not.toContain("remove_column");

    const cols = async (board?: string) => {
      const r = await mcp.callTool("list_tickets", board ? { board } : {});
      return (
        (r.structuredContent as { columns?: { name: string }[] }).columns?.map(
          (c) => c.name,
        ) ?? []
      );
    };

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
    const after = await cols();
    expect(after).toContain("qa2");
    expect(after).toContain("qa2-x");
    expect(await cols("OT1")).not.toContain("qa2");
  });
});
