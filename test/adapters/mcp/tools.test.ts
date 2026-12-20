import { describe, expect, test } from "bun:test";
import { seedF2, seedF3, withMcp } from "../../support/index.ts";

export const TOOLS = [
  "create_board",
  "release_board_claims",
  "add_column",
  "rename_column",
  "reorder_column",
  "set_column_flags",
  "list_tickets",
  "get_ticket",
  "create_ticket",
  "update_ticket",
  "move_ticket",
  "next_ticket",
  "claim_ticket",
  "release_ticket",
  "get_claim_history",
  "link_tickets",
  "unlink_tickets",
  "delete_tag",
];

const FORBIDDEN = [
  "remove_column",
  "rename_tag",
  "merge_tags",
  "delete_board",
  "list_boards",
  "list_reltypes",
  "archive_ticket",
  "purge_ticket",
  "doctor",
  "migrate",
  "backup",
  "restore",
  "export_ticket",
  "ticket_template",
  "create_from_markdown",
  "set_stale_threshold",
];

describe("MCP tool list", () => {
  test("TC-MCP-001 the tool list is exactly the 18 tools", async () => {
    const store = await seedF2();
    await withMcp({ store }, async (mcp) => {
      const tools = await mcp.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([...TOOLS].sort());
      for (const t of tools) expect(t.inputSchema.type).toBe("object");
      expect(
        tools
          .map((t) => ({ name: t.name, description: t.description }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ).toMatchSnapshot();
    });
  });

  test("TC-MCP-002 tools that must not exist", async () => {
    const store = await seedF2();
    await withMcp({ store }, async (mcp) => {
      const names = (await mcp.listTools()).map((t) => t.name);
      for (const f of FORBIDDEN) expect(names).not.toContain(f);
      const r = await mcp.callTool("delete_board", { board: "LPF1" });
      expect(r.isError).toBe(true);
      const text = r.content[0]?.text ?? "";
      expect(text).toMatch(/unknown tool/i);
      expect(text).toContain("delete_board");
    });
  });

  test("TC-PRG-010 purge and archive are not MCP tools", async () => {
    const store = await seedF2();
    await withMcp({ store }, async (mcp) => {
      const names = (await mcp.listTools()).map((t) => t.name);
      expect(names).not.toContain("purge_ticket");
      expect(names).not.toContain("archive_ticket");
      for (const name of ["purge_ticket", "archive_ticket"]) {
        const r = await mcp.callTool(name, { id: "LPF1-1" });
        expect(r.isError).toBe(true);
      }
    });
  });

  test("TC-MCP-009 each tool has structured content and a one-line summary", async () => {
    const store = await seedF3();
    await withMcp({ store, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
      // safe order: reads, then writes; each entry is [tool, input]
      const calls: [string, Record<string, unknown>][] = [
        ["create_board", { name: "Docs Team" }],
        ["list_tickets", {}],
        ["get_ticket", { id: "LPF1-1" }],
        ["create_ticket", { title: "New one" }],
        ["update_ticket", { id: "LPF1-1", title: "Renamed", tags_add: ["x"] }],
        ["move_ticket", { id: "LPF1-1", column: "todo" }],
        ["next_ticket", { column: "todo" }],
        ["claim_ticket", { id: "LPF1-2", holder: "agent-a" }],
        ["get_claim_history", { id: "LPF1-2" }],
        ["release_ticket", { id: "LPF1-2", holder: "agent-a" }],
        ["link_tickets", { from: "LPF1-3", type: "depends-on", to: "LPF1-1" }],
        [
          "unlink_tickets",
          { from: "LPF1-3", type: "depends-on", to: "LPF1-1" },
        ],
        ["delete_tag", { tag: "x", replace_with: "y" }],
        ["add_column", { name: "qa" }],
        ["rename_column", { column: "qa", name: "qa2" }],
        ["reorder_column", { column: "qa2", position: 1 }],
        ["set_column_flags", { column: "qa2", auto_release: true }],
        ["release_board_claims", { board: "LPF1" }],
      ];
      expect(calls.length).toBe(18 - 0);
      for (const [name, input] of calls) {
        const r = await mcp.callTool(name, input);
        expect(r.isError, `${name}: ${r.content[0]?.text}`).toBeFalsy();
        expect(r.structuredContent, name).toBeDefined();
        expect(r.content[0].text.includes("\n"), name).toBe(false);
        expect(r.content[0].text.length, name).toBeGreaterThan(0);
        if (
          [
            "get_ticket",
            "create_ticket",
            "update_ticket",
            "move_ticket",
          ].includes(name)
        ) {
          const t = r.structuredContent as { board: string; rev: number };
          expect(t.board).toBe("LPF1");
          expect(typeof t.rev).toBe("number");
        }
      }
    });
  });

  test("TC-MCP-027 every response names the board", async () => {
    const store = await seedF3();
    await withMcp({ store }, async (mcp) => {
      for (const board of ["LPF1", "OT1"]) {
        const list = await mcp.callTool("list_tickets", { board });
        expect((list.structuredContent as { board: string }).board).toBe(board);
        const created = await mcp.callTool("create_ticket", {
          board,
          title: "t",
        });
        expect((created.structuredContent as { board: string }).board).toBe(
          board,
        );
        const next = await mcp.callTool("next_ticket", {
          board,
          column: "backlog",
        });
        const n = next.structuredContent as { board: string } | null;
        if (n) expect(n.board).toBe(board);
        else expect(next.content[0].text).toContain(board);
      }
    });
  });
});
