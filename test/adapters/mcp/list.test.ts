import { expect, test } from "bun:test";
import {
  seedF1,
  seedHome,
  seedMany,
  tmpKbHome,
  withMcp,
} from "../../support/index.ts";

type Page = {
  board: string;
  tickets: Record<string, unknown>[];
  next_cursor?: string;
};

test("TC-MCP-012 list_tickets is small and pages", async () => {
  const home = tmpKbHome();
  try {
    await seedHome(home, seedF1());
    await seedMany("LPF1", 120, { store: home });
    await withMcp({ home, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
      const first = await mcp.callTool("list_tickets", {});
      const page = first.structuredContent as Page;
      expect(page.tickets).toHaveLength(50);
      for (const t of page.tickets) expect(t).not.toHaveProperty("description");
      expect(page.next_cursor).toBeTruthy();
      expect(first.content[0].text).toContain("70");
      expect(first.content[0].text.toLowerCase()).toMatch(/cursor|filter/);
      expect(JSON.stringify(page).length).toBeLessThan(20_000);

      const second = await mcp.callTool("list_tickets", {
        cursor: page.next_cursor,
      });
      const p2 = second.structuredContent as Page;
      expect(p2.tickets).toHaveLength(50);
      expect(p2.tickets[0]?.id).not.toBe(page.tickets[0]?.id);

      const big = await mcp.callTool("list_tickets", { limit: 200 });
      expect((big.structuredContent as Page).tickets.length).toBe(120);

      const over = await mcp.callTool("list_tickets", { limit: 201 });
      expect(over.isError).toBe(true); // OQ-13
      expect((over.structuredContent as { code: string }).code).toBe(
        "invalid_input",
      );
    });
  } finally {
    home.restore();
  }
});
