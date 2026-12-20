import { describe, expect, test } from "bun:test";
import { seedF3, withMcp, withMcpDefect } from "../../support/index.ts";

type Err = { code?: string; message: string; [k: string]: unknown };
const err = (r: { structuredContent?: unknown }) => r.structuredContent as Err;

describe("MCP errors", () => {
  test("TC-MCP-010 each tool returns each error it can, as an error result", async () => {
    const store = await seedF3();
    await withMcp({ store }, async (mcp) => {
      // [tool, input, code]; no KB_BOARD is set so board-taking tools see board_required
      const cases: [string, Record<string, unknown>, string][] = [
        ["create_board", { name: "Learning Platform FE" }, "board_exists"],
        ["release_board_claims", { board: "NOPE9" }, "board_not_found"],
        ["add_column", { name: "x" }, "board_required"],
        ["rename_column", { column: "todo", name: "y" }, "board_required"],
        ["reorder_column", { column: "todo", position: 1 }, "board_required"],
        ["set_column_flags", { column: "todo", done: false }, "board_required"],
        ["add_column", { board: "NOPE9", name: "x" }, "board_not_found"],
        ["list_tickets", {}, "board_required"],
        ["next_ticket", {}, "board_required"],
        ["get_ticket", { id: "LPF1-99" }, "ticket_not_found"],
        ["update_ticket", { id: "LPF1-99", title: "x" }, "ticket_not_found"],
        ["move_ticket", { id: "LPF1-99", column: "todo" }, "ticket_not_found"],
        ["get_claim_history", { id: "LPF1-99" }, "ticket_not_found"],
        ["create_ticket", { board: "LPF1", title: "" }, "invalid_input"],
        ["release_ticket", { id: "LPF1-2", holder: "agent-b" }, "not_claimed"],
        [
          "link_tickets",
          { from: "LPF1-1", type: "depends-on", to: "OT1-1" },
          "invalid_input",
        ],
        [
          "unlink_tickets",
          { from: "LPF1-99", type: "depends-on", to: "LPF1-1" },
          "ticket_not_found",
        ],
      ];
      for (const [tool, input, code] of cases) {
        const r = await mcp.callTool(tool, input);
        expect(r.isError, `${tool} ${code}`).toBe(true);
        expect(err(r).code, `${tool} ${code}`).toBe(code);
        expect(typeof err(r).message).toBe("string");
      }
      // already_claimed, not_claim_holder
      await mcp.callTool("claim_ticket", { id: "LPF1-2", holder: "agent-a" });
      const claimed = await mcp.callTool("claim_ticket", {
        id: "LPF1-2",
        holder: "agent-b",
      });
      expect(err(claimed).code).toBe("already_claimed");
      const notHolder = await mcp.callTool("release_ticket", {
        id: "LPF1-2",
        holder: "agent-b",
      });
      expect(err(notHolder).code).toBe("not_claim_holder");
      // cycle_detected, tag_in_use
      await mcp.callTool("link_tickets", {
        from: "LPF1-2",
        type: "depends-on",
        to: "LPF1-3",
      });
      const cycle = await mcp.callTool("link_tickets", {
        from: "LPF1-3",
        type: "depends-on",
        to: "LPF1-2",
      });
      expect(err(cycle).code).toBe("cycle_detected");
      await mcp.callTool("update_ticket", { id: "LPF1-2", tags_add: ["a"] });
      await mcp.callTool("update_ticket", { id: "LPF1-3", tags_add: ["b"] });
      const inUse = await mcp.callTool("merge_tags", {
        board: "LPF1",
        tags: ["a", "b"],
        into: "c",
      });
      expect(err(inUse).code).toBe("tag_in_use");
    });
  });

  test("TC-MCP-010 store-level errors on every tool: schema_outdated, schema_too_new, db_busy", async () => {
    for (const [mode, code] of [
      ["outdated", "schema_outdated"],
      ["too_new", "schema_too_new"],
      ["locked", "db_busy"],
    ] as const) {
      const store = await seedF3();
      await withMcp({ store, storeState: mode }, async (mcp) => {
        for (const tool of ["list_tickets", "get_ticket", "claim_ticket"]) {
          const r = await mcp.callTool(tool, {
            board: "LPF1",
            id: "LPF1-1",
            holder: "agent-a",
          });
          expect(r.isError, `${tool} ${code}`).toBe(true);
          expect(err(r).code).toBe(code);
        }
      });
    }
  });

  test("TC-MCP-011 error messages are written for the agent", async () => {
    const store = await seedF3();
    await withMcp({ store }, async (mcp) => {
      const board = await mcp.callTool("list_tickets", {});
      expect(err(board).message).toContain("LPF1");
      expect(err(board).message).toContain("OT1");
      const nf = await mcp.callTool("list_tickets", { board: "NOPE9" });
      expect(err(nf).message).toContain("LPF1");

      await mcp.callTool("claim_ticket", { id: "LPF1-2", holder: "agent-a" });
      const claimed = await mcp.callTool("claim_ticket", {
        id: "LPF1-2",
        holder: "agent-b",
      });
      expect(err(claimed).message).toContain("agent-a");
      expect(err(claimed).message.toLowerCase()).toMatch(
        /stale|fresh|active|ago/,
      );

      await mcp.callTool("link_tickets", {
        from: "LPF1-2",
        type: "depends-on",
        to: "LPF1-3",
      });
      const cycle = await mcp.callTool("link_tickets", {
        from: "LPF1-3",
        type: "depends-on",
        to: "LPF1-2",
      });
      expect(err(cycle).message).toContain("LPF1-2");
      expect(err(cycle).message).toContain("LPF1-3");

      await mcp.callTool("update_ticket", {
        id: "LPF1-2",
        tags_add: ["a", "b"],
      });
      const inUse = await mcp.callTool("merge_tags", {
        board: "LPF1",
        tags: ["a"],
        into: "b",
      });
      expect(err(inUse).message).toContain("LPF1-2");
      expect(err(inUse).message).toContain("agent-a");
    });
  });

  test("TC-MCP-023 unexpected errors", async () => {
    const stderr: string[] = [];
    await withMcpDefect(
      { onStderr: (s: string) => stderr.push(s) },
      async (mcp) => {
        const r = await mcp.callTool("list_tickets", { board: "LPF1" });
        expect(r.isError).toBe(true);
        expect(err(r).code).toBeUndefined();
        expect(r.content[0].text).not.toContain("injected defect");
      },
    );
    expect(stderr.join("")).toContain("injected defect");
  });
});
