import { expect, test } from "bun:test";
import { tmpKbHome, withMcp } from "../../support/index.ts";

test("TC-MCP-004 create_board", async () => {
  await tmpKbHome();
  await withMcp({}, async (mcp) => {
    const first = await mcp.callTool("create_board", {
      name: "Learning Platform FE",
    });
    expect(first.isError).toBeFalsy();
    expect((first.structuredContent as { board_id: string }).board_id).toBe(
      "LPF1",
    );

    const second = await mcp.callTool("create_board", {
      name: "Learning Platform FE",
    });
    expect(second.isError).toBe(true);
    const err = second.structuredContent as { code: string; message: string };
    expect(err.code).toBe("board_exists");
    expect(JSON.stringify(err)).toContain("LPF1");
  });
});
