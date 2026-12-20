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
        [
          "release_board_claims",
          { board: "NOPE9", holder: "agent-a" },
          "board_not_found",
        ],
        ["add_column", { name: "x" }, "board_required"],
        ["rename_column", { column: "todo", name: "y" }, "board_required"],
        ["reorder_column", { column: "todo", position: 1 }, "board_required"],
        [
          "set_column_flags",
          { column: "todo", auto_release: false },
          "board_required",
        ],
        ["add_column", { board: "NOPE9", name: "x" }, "board_not_found"],
        [
          "rename_column",
          { board: "NOPE9", column: "todo", name: "y" },
          "board_not_found",
        ],
        [
          "reorder_column",
          { board: "NOPE9", column: "todo", position: 1 },
          "board_not_found",
        ],
        [
          "set_column_flags",
          { board: "NOPE9", column: "todo", auto_release: false },
          "board_not_found",
        ],
        ["list_tickets", {}, "board_required"],
        ["next_ticket", { column: "todo" }, "board_required"],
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
        ["delete_tag", { tag: "a" }, "board_required"],
        ["delete_tag", { board: "LPF1", tag: "zz" }, "tag_not_found"],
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
      const inUse = await mcp.callTool("delete_tag", {
        board: "LPF1",
        tag: "a",
        replace_with: "b",
      });
      expect(err(inUse).code).toBe("tag_in_use");
    });
  });

  test("TC-MCP-010 store-level errors: schema errors on every tool, db_busy on writes", async () => {
    // One valid input per tool on F3 (all 18 tools in RFC-0006 §3); true marks the 14
    // write tools, which are the ones that can fail with db_busy (RFC-0003 §3, Db.write).
    const inputs: [string, Record<string, unknown>, boolean][] = [
      ["create_board", { name: "Docs Team" }, true],
      ["release_board_claims", { board: "LPF1", holder: "agent-a" }, true],
      ["add_column", { board: "LPF1", name: "qa" }, true],
      ["rename_column", { board: "LPF1", column: "todo", name: "qa" }, true],
      ["reorder_column", { board: "LPF1", column: "todo", position: 1 }, true],
      [
        "set_column_flags",
        { board: "LPF1", column: "todo", auto_release: false },
        true,
      ],
      ["list_tickets", { board: "LPF1" }, false],
      ["get_ticket", { id: "LPF1-1" }, false],
      ["create_ticket", { board: "LPF1", title: "New" }, true],
      ["update_ticket", { id: "LPF1-1", title: "Renamed" }, true],
      ["move_ticket", { id: "LPF1-1", column: "todo" }, true],
      ["next_ticket", { board: "LPF1", column: "todo" }, false],
      ["claim_ticket", { id: "LPF1-1", holder: "agent-a" }, true],
      ["release_ticket", { id: "LPF1-1", holder: "agent-a" }, true],
      ["get_claim_history", { id: "LPF1-1" }, false],
      [
        "link_tickets",
        { from: "LPF1-2", type: "depends-on", to: "LPF1-1" },
        true,
      ],
      [
        "unlink_tickets",
        { from: "LPF1-2", type: "depends-on", to: "LPF1-1" },
        true,
      ],
      ["delete_tag", { board: "LPF1", tag: "a", replace_with: "b" }, true],
    ];
    expect(inputs).toHaveLength(18);
    expect(inputs.filter(([, , write]) => write)).toHaveLength(14);
    for (const [mode, code, writesOnly] of [
      ["outdated", "schema_outdated", false],
      ["too_new", "schema_too_new", false],
      ["locked", "db_busy", true],
    ] as const) {
      const store = await seedF3();
      await withMcp({ store, storeState: mode }, async (mcp) => {
        for (const [tool, input, write] of inputs) {
          if (writesOnly && !write) continue;
          const r = await mcp.callTool(tool, input);
          expect(r.isError, `${tool} ${code}`).toBe(true);
          expect(err(r).code, `${tool} ${code}`).toBe(code);
          expect(typeof err(r).message, `${tool} ${code}`).toBe("string");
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
        tags_add: ["a"],
      });
      const inUse = await mcp.callTool("delete_tag", {
        board: "LPF1",
        tag: "a",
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
