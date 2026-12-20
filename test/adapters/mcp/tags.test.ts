import { expect, test } from "bun:test";
import { seedF2, withMcp } from "../../support/index.ts";

test("TC-MCP-019 delete_tag", async () => {
  const store = await seedF2();
  await withMcp({ store, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
    await mcp.callTool("update_ticket", { id: "LPF1-1", tags_add: ["a"] });
    await mcp.callTool("update_ticket", { id: "LPF1-2", tags_add: ["b"] });
    await mcp.callTool("update_ticket", { id: "LPF1-3", tags_add: ["a"] });

    // Delete with a replacement that does not exist yet.
    const replaced = await mcp.callTool("delete_tag", {
      tag: "a",
      replace_with: "c",
    });
    expect(replaced.isError).toBeFalsy();
    const replacedOut = JSON.stringify(replaced.structuredContent);
    expect(replacedOut).toContain("LPF1-1");
    expect(replacedOut).toContain("LPF1-3");

    // Delete without a replacement.
    const dropped = await mcp.callTool("delete_tag", { tag: "b" });
    expect(dropped.isError).toBeFalsy();
    expect(JSON.stringify(dropped.structuredContent)).toContain("LPF1-2");

    // Unknown tag.
    const unknown = await mcp.callTool("delete_tag", { tag: "zz" });
    expect(unknown.isError).toBe(true);
    expect((unknown.structuredContent as { code: string }).code).toBe(
      "tag_not_found",
    );

    // A claimed ticket blocks the delete.
    await mcp.callTool("update_ticket", { id: "LPF1-3", tags_add: ["d"] });
    await mcp.callTool("claim_ticket", { id: "LPF1-3", holder: "agent-a" });
    const blocked = await mcp.callTool("delete_tag", { tag: "d" });
    expect(blocked.isError).toBe(true);
    expect((blocked.structuredContent as { code: string }).code).toBe(
      "tag_in_use",
    );
    expect(JSON.stringify(blocked.structuredContent)).toContain("LPF1-3");
    expect(JSON.stringify(blocked.structuredContent)).toContain("agent-a");
  });
});
