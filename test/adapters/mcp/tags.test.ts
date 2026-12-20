import { expect, test } from "bun:test";
import { seedF2, withMcp } from "../../support/index.ts";

test("TC-MCP-019 merge_tags", async () => {
  const store = await seedF2();
  await withMcp({ store, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
    await mcp.callTool("update_ticket", { id: "LPF1-1", tags_add: ["a"] });
    await mcp.callTool("update_ticket", { id: "LPF1-2", tags_add: ["b"] });
    const r = await mcp.callTool("merge_tags", { tags: ["a", "b"], into: "c" });
    expect(r.isError).toBeFalsy();
    const out = JSON.stringify(r.structuredContent);
    expect(out).toContain("LPF1-1");
    expect(out).toContain("LPF1-2");

    await mcp.callTool("update_ticket", { id: "LPF1-3", tags_add: ["d"] });
    await mcp.callTool("claim_ticket", { id: "LPF1-3", holder: "agent-a" });
    const blocked = await mcp.callTool("merge_tags", {
      tags: ["d"],
      into: "c",
    });
    expect(blocked.isError).toBe(true);
    expect((blocked.structuredContent as { code: string }).code).toBe(
      "tag_in_use",
    );
    expect(JSON.stringify(blocked.structuredContent)).toContain("LPF1-3");
    expect(JSON.stringify(blocked.structuredContent)).toContain("agent-a");
  });
});
