import { describe, expect, test } from "bun:test";
import { seedF1, seedF2, seedF3, withMcp } from "../../support/index.ts";

type Err = { code: string; message: string };

describe("MCP environment defaults", () => {
  test("TC-MCP-005 defaults from KB_BOARD and KB_AGENT", async () => {
    const store = await seedF3();
    await withMcp(
      { store, env: { KB_BOARD: "LPF1", KB_AGENT: "agent-a" } },
      async (mcp) => {
        const a = await mcp.callTool("list_tickets", {});
        expect((a.structuredContent as { board: string }).board).toBe("LPF1");
        const b = await mcp.callTool("list_tickets", { board: "OT1" });
        expect((b.structuredContent as { board: string }).board).toBe("OT1");
        const c = await mcp.callTool("claim_ticket", { id: "LPF1-2" });
        expect(c.isError).toBeFalsy();
        expect(JSON.stringify(c.structuredContent)).toContain("agent-a");
        const d = await mcp.callTool("claim_ticket", {
          id: "LPF1-3",
          holder: "agent-b",
        });
        expect(d.isError).toBeFalsy();
        expect(JSON.stringify(d.structuredContent)).toContain("agent-b");
      },
    );
  });

  test("TC-MCP-006 missing environment", async () => {
    const store = await seedF3();
    await withMcp({ store, env: {} }, async (mcp) => {
      const list = await mcp.callTool("list_tickets", {});
      expect(list.isError).toBe(true);
      const e = list.structuredContent as Err;
      expect(e.code).toBe("board_required");
      expect(e.message).toContain("LPF1");
      expect(e.message).toContain("OT1");

      const claim = await mcp.callTool("claim_ticket", { id: "LPF1-2" });
      expect(claim.isError).toBe(true);
      expect((claim.structuredContent as Err).code).toBe("invalid_input");
      expect((claim.structuredContent as Err).message).toContain("holder");
    });
    const f1 = await seedF1();
    await withMcp({ store: f1, env: {} }, async (mcp) => {
      const r = await mcp.callTool("list_tickets", {});
      expect(r.isError).toBeFalsy();
    });
  });

  test("an empty KB_BOARD is not set", async () => {
    await withMcp(
      { store: await seedF1(), env: { KB_BOARD: "" } },
      async (mcp) => {
        const one = await mcp.callTool("list_tickets", {});
        expect((one.structuredContent as { board: string }).board).toBe("LPF1");
      },
    );
    await withMcp(
      { store: await seedF3(), env: { KB_BOARD: "" } },
      async (mcp) => {
        const several = await mcp.callTool("list_tickets", {});
        expect((several.structuredContent as Err).code).toBe("board_required");
      },
    );
  });

  test("TC-MCP-007 KB_BOARD holds a name", async () => {
    const store = await seedF1();
    await withMcp(
      { store, env: { KB_BOARD: "Learning Platform FE" } },
      async (mcp) => {
        const r = await mcp.callTool("list_tickets", {});
        expect(r.isError).toBe(true);
        const e = r.structuredContent as Err;
        expect(e.code).toBe("board_not_found");
        expect(e.message).toContain("LPF1");
      },
    );
  });

  test("TC-MCP-008 release_board_claims always needs a board", async () => {
    const store = await seedF1();
    await withMcp(
      { store, env: { KB_BOARD: "LPF1", KB_AGENT: "agent-a" } },
      async (mcp) => {
        const without = await mcp.callTool("release_board_claims", {});
        expect(without.isError).toBe(true);
        expect((without.structuredContent as Err).code).toBe("board_required");
        const withBoard = await mcp.callTool("release_board_claims", {
          board: "LPF1",
        });
        expect(withBoard.isError).toBeFalsy();
      },
    );
  });

  test("TC-MCP-030 an empty holder string", async () => {
    const store = await seedF2();
    await withMcp(
      { store, env: { KB_BOARD: "LPF1", KB_AGENT: "agent-a" } },
      async (mcp) => {
        const r = await mcp.callTool("claim_ticket", {
          id: "LPF1-2",
          holder: "",
        });
        expect(r.isError).toBe(true);
        expect((r.structuredContent as Err).code).toBe("invalid_input"); // OQ-10
        const t = await mcp.callTool("get_ticket", { id: "LPF1-2" });
        expect(
          (t.structuredContent as { claim: unknown }).claim ?? null,
        ).toBeNull();
      },
    );
  });
});
