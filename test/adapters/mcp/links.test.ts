import { expect, test } from "bun:test";
import { seedF3, withMcp } from "../../support/index.ts";

type Err = { code: string; path?: string[]; message: string };

test("TC-MCP-018 link tools", async () => {
  const store = await seedF3();
  await withMcp({ store, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
    const ok = await mcp.callTool("link_tickets", {
      from: "LPF1-3",
      type: "depends-on",
      to: "LPF1-1",
    });
    expect(ok.isError).toBeFalsy();

    const cycle = await mcp.callTool("link_tickets", {
      from: "LPF1-1",
      type: "depends-on",
      to: "LPF1-3",
    });
    expect(cycle.isError).toBe(true);
    expect((cycle.structuredContent as Err).code).toBe("cycle_detected");
    expect(JSON.stringify(cycle.structuredContent)).toContain("LPF1-3");

    const cross = await mcp.callTool("link_tickets", {
      from: "LPF1-1",
      type: "depends-on",
      to: "OT1-1",
    });
    expect((cross.structuredContent as Err).code).toBe("invalid_input");

    const un = await mcp.callTool("unlink_tickets", {
      from: "LPF1-3",
      type: "depends-on",
      to: "LPF1-1",
    });
    expect(un.isError).toBeFalsy();
    const t = await mcp.callTool("get_ticket", { id: "LPF1-3" });
    expect(
      JSON.stringify((t.structuredContent as { links: unknown }).links),
    ).not.toContain("LPF1-1");
  });
});
