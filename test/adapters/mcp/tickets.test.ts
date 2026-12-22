import { describe, expect, test } from "bun:test";
import { seedF2, withMcp } from "../../support/index.ts";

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
          type: "is-blocked-by",
          to: "LPF1-1",
        });
        await mcp.callTool("claim_ticket", { id: "LPF1-3" });
        const r = await mcp.callTool("get_ticket", { id: "LPF1-3" });
        expect(r.isError).toBeFalsy();
        const t = r.structuredContent as Record<string, unknown>;
        expect(t.body).toBe("Body text");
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
        body?: string;
        tags: string[];
      };
      expect(t.title).toBe("New title");
      expect(t.body).toBe("New body");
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

  test("TC-MCP-031 list_tickets link filters", async () => {
    const store = await seedF2();
    await withMcp(
      { store, env: { KB_BOARD: "LPF1", KB_AGENT: "agent-a" } },
      async (mcp) => {
        for (const [from, to] of [
          ["LPF1-1", "LPF1-2"],
          ["LPF1-4", "LPF1-3"],
        ] as const) {
          const linked = await mcp.callTool("link_tickets", {
            from,
            type: "blocks",
            to,
          });
          expect(linked.isError).toBeFalsy();
        }
        const ids = async (args: Record<string, unknown>) => {
          const r = await mcp.callTool("list_tickets", args);
          expect(r.isError).toBeFalsy();
          return (r.structuredContent as { tickets: { id: string }[] }).tickets
            .map((t) => t.id)
            .sort();
        };
        // A link is seen from both ends: 1 and 4 block; 2 and 3 are blocked.
        expect(await ids({ has_link: ["blocks"] })).toEqual([
          "LPF1-1",
          "LPF1-4",
        ]);
        expect(await ids({ no_link: ["is-blocked-by"] })).toEqual([
          "LPF1-1",
          "LPF1-4",
        ]);
        expect(
          await ids({ has_link: ["blocks"], no_link: ["is-blocked-by"] }),
        ).toEqual(["LPF1-1", "LPF1-4"]);
        expect(await ids({ has_link: ["is-blocked-by"] })).toEqual([
          "LPF1-2",
          "LPF1-3",
        ]);
        // "Every type": no ticket has both, so the list is empty.
        expect(await ids({ has_link: ["blocks", "is-blocked-by"] })).toEqual(
          [],
        );
        // "Any type": every ticket has one of the two, so the list is empty.
        expect(await ids({ no_link: ["blocks", "is-blocked-by"] })).toEqual([]);

        const unknown = await mcp.callTool("list_tickets", {
          has_link: ["nope"],
        });
        expect(unknown.isError).toBe(true);
        expect((unknown.structuredContent as { code: string }).code).toBe(
          "reltype_not_found",
        );
        const text = unknown.content[0]?.text ?? "";
        expect(text).toContain("nope");

        const wrong = await mcp.callTool("list_tickets", {
          has_link: "blocks",
        });
        expect(wrong.isError).toBe(true);
        expect((wrong.structuredContent as { code: string }).code).toBe(
          "invalid_input",
        );

        const tools = await mcp.listTools();
        const description =
          tools.find((t) => t.name === "list_tickets")?.description ?? "";
        expect(description).toContain("has_link");
        expect(description).toContain("no_link");
        expect(description).toMatch(/every/i);
        expect(description).toMatch(/none/i);
      },
    );
  });
});
