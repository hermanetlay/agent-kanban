import { describe, expect, test } from "bun:test";
import { seedF2, withMcp } from "../../support/index.ts";

type Err = {
  code: string;
  holder?: string;
  stale?: boolean;
  claimed_at?: string;
};
const err = (r: { structuredContent?: unknown }) => r.structuredContent as Err;
const env = { KB_BOARD: "LPF1" };

describe("MCP claim tools", () => {
  test("TC-MCP-016 claim_ticket and release_ticket", async () => {
    const store = await seedF2();
    await withMcp({ store, env }, async (mcp) => {
      const tools = await mcp.listTools();
      const desc =
        tools.find((t) => t.name === "claim_ticket")?.description ?? "";
      expect(desc).toContain("already_claimed");
      expect(desc).toContain("force");

      const a = await mcp.callTool("claim_ticket", {
        id: "LPF1-2",
        holder: "agent-a",
      });
      expect(a.isError).toBeFalsy();
      const b = await mcp.callTool("claim_ticket", {
        id: "LPF1-2",
        holder: "agent-b",
      });
      expect(b.isError).toBe(true);
      expect(err(b).code).toBe("already_claimed");
      expect(err(b).holder).toBe("agent-a");
      expect(err(b).claimed_at).toBeTruthy();
      expect(typeof err(b).stale).toBe("boolean");

      const nope = await mcp.callTool("release_ticket", {
        id: "LPF1-2",
        holder: "agent-b",
      });
      expect(err(nope).code).toBe("not_claim_holder");

      const forced = await mcp.callTool("release_ticket", {
        id: "LPF1-2",
        holder: "agent-b",
        force: true,
      });
      expect(forced.isError).toBeFalsy();
      expect(JSON.stringify(forced.structuredContent)).toContain("agent-a");

      const again = await mcp.callTool("claim_ticket", {
        id: "LPF1-2",
        holder: "agent-a",
      });
      expect(again.isError).toBeFalsy();
    });
  });

  test("TC-MCP-017 move_ticket and auto-release", async () => {
    const store = await seedF2();
    await withMcp({ store, env }, async (mcp) => {
      await mcp.callTool("claim_ticket", { id: "LPF1-4", holder: "agent-a" });
      const held = async () =>
        (await mcp.callTool("get_ticket", { id: "LPF1-4" }))
          .structuredContent as { claim?: unknown };

      await mcp.callTool("move_ticket", {
        id: "LPF1-4",
        column: "in-progress",
        position: "top",
      });
      expect((await held()).claim).toBeTruthy();
      await mcp.callTool("move_ticket", { id: "LPF1-4", column: "review" });
      expect((await held()).claim).toBeTruthy();
      await mcp.callTool("move_ticket", { id: "LPF1-4", column: "done" });
      expect((await held()).claim ?? null).toBeNull();
    });
  });

  test("TC-MCP-021 get_claim_history", async () => {
    const store = await seedF2();
    await withMcp({ store, env }, async (mcp) => {
      await mcp.callTool("claim_ticket", { id: "LPF1-2", holder: "agent-a" });
      await mcp.callTool("claim_ticket", { id: "LPF1-2", holder: "agent-a" }); // re-claim
      await mcp.callTool("release_ticket", {
        id: "LPF1-2",
        holder: "agent-b",
        force: true,
      });
      await mcp.callTool("claim_ticket", { id: "LPF1-2", holder: "agent-b" });
      const r = await mcp.callTool("get_claim_history", { id: "LPF1-2" });
      expect(r.isError).toBeFalsy();
      const entries = (
        r.structuredContent as { entries: Record<string, unknown>[] }
      ).entries;
      expect(entries.map((e) => e.action)).toEqual([
        "claim",
        "force-release",
        "re-claim",
        "claim",
      ]);
      for (const e of entries) {
        for (const k of [
          "ticket",
          "action",
          "holder",
          "performed_by",
          "time",
        ]) {
          expect(e, k).toHaveProperty(k);
        }
      }
    });
  });

  test("TC-MCP-026 start in two calls", async () => {
    const store = await seedF2();
    await withMcp({ store, env }, async (mcp) => {
      const next = await mcp.callTool("next_ticket", {});
      const id = (next.structuredContent as { id: string }).id;
      expect(id).toBeTruthy();
      const claim = await mcp.callTool("claim_ticket", {
        id,
        holder: "agent-a",
      });
      expect(claim.isError).toBeFalsy();
      const t = await mcp.callTool("get_ticket", { id });
      expect(
        JSON.stringify((t.structuredContent as { claim: unknown }).claim),
      ).toContain("agent-a");
    });
  });
});
