import { describe, expect, test } from "bun:test";
import { seedF1, seedF2, withMcp } from "../../support/index.ts";

describe("MCP ticket tools", () => {
  test("TC-MCP-013 get_ticket", async () => {
    const store = await seedF2();
    await withMcp(
      { store, env: { KB_BOARD: "LPF1", KB_AGENT: "agent-a" } },
      async (mcp) => {
        await mcp.callTool("update_ticket", {
          id: "LPF1-3",
          body: "Body text",
          tags_add: ["ui"],
        });
        await mcp.callTool("link_tickets", {
          from: "LPF1-3",
          type: "depends-on",
          to: "LPF1-1",
        });
        await mcp.callTool("claim_ticket", { id: "LPF1-3" });
        const r = await mcp.callTool("get_ticket", { id: "LPF1-3" });
        expect(r.isError).toBeFalsy();
        const t = r.structuredContent as Record<string, unknown>;
        expect(t.description).toBe("Body text");
        expect(typeof t.rev).toBe("number");
        expect(t.tags).toEqual(["ui"]);
        expect(t.board).toBe("LPF1");
        expect(JSON.stringify(t.links)).toContain("LPF1-1");
        expect(JSON.stringify(t.claim)).toContain("agent-a");
        expect(JSON.stringify(t.claim)).toContain("stale");
        const other = await mcp.callTool("get_ticket", { id: "LPF1-1" });
        expect(
          JSON.stringify((other.structuredContent as { links: unknown }).links),
        ).toContain("LPF1-3");
      },
    );
  });

  test("TC-MCP-014 update_ticket has no rev check", async () => {
    const store = await seedF2();
    await withMcp({ store, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
      const tools = await mcp.listTools();
      const update = tools.find((t) => t.name === "update_ticket");
      expect(Object.keys(update?.inputSchema.properties ?? {})).not.toContain(
        "rev",
      );

      await mcp.callTool("update_ticket", { id: "LPF1-1", tags_add: ["old"] });
      const r = await mcp.callTool("update_ticket", {
        id: "LPF1-1",
        title: "New title",
        body: "New body",
        tags_add: ["new"],
        tags_remove: ["old"],
      });
      expect(r.isError).toBeFalsy();
      const t = r.structuredContent as {
        title: string;
        description?: string;
        tags: string[];
      };
      expect(t.title).toBe("New title");
      expect(t.description).toBe("New body");
      expect(t.tags).toEqual(["new"]);

      const extra = await mcp.callTool("update_ticket", {
        id: "LPF1-1",
        title: "x",
        rev: 1,
      });
      expect(extra.isError).toBe(true); // OQ-7
      expect((extra.structuredContent as { code: string }).code).toBe(
        "invalid_input",
      );
    });
  });

  test("TC-MCP-015 next_ticket with nothing to do", async () => {
    const store = await seedF1();
    await withMcp({ store, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
      const r = await mcp.callTool("next_ticket", { column: "todo" });
      expect(r.isError).toBeFalsy();
      expect(r.structuredContent).toEqual({ ticket: null });
      expect(r.content[0].text.length).toBeGreaterThan(0);
    });
  });
});
