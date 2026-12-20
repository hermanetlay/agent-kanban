import { expect, test } from "bun:test";
import { Effect } from "effect";
import { rawSql, seedF3, withMcp } from "../../support/index.ts";

type Err = { code: string; path?: string[]; message: string };

const seeded = Effect.gen(function* () {
  const h = yield* seedF3();
  yield* rawSql("update tickets set archived = 1 where id = 'LPF1-4'");
  return h;
});

test("TC-MCP-018 link tools", async () => {
  await withMcp({ store: seeded, env: { KB_BOARD: "LPF1" } }, async (mcp) => {
    const ok = await mcp.callTool("link_tickets", {
      from: "LPF1-1",
      type: "blocks",
      to: "LPF1-3",
    });
    expect(ok.isError).toBeFalsy();

    // The reverse direction forms a loop and succeeds: there is no cycle check.
    const loop = await mcp.callTool("link_tickets", {
      from: "LPF1-3",
      type: "blocks",
      to: "LPF1-1",
    });
    expect(loop.isError).toBeFalsy();

    const self = await mcp.callTool("link_tickets", {
      from: "LPF1-2",
      type: "blocks",
      to: "LPF1-2",
    });
    expect(self.isError).toBe(true);
    expect((self.structuredContent as Err).code).toBe("invalid_input");

    const archived = await mcp.callTool("link_tickets", {
      from: "LPF1-4",
      type: "blocks",
      to: "LPF1-2",
    });
    expect(archived.isError).toBe(true);
    expect((archived.structuredContent as Err).code).toBe("invalid_input");

    const cross = await mcp.callTool("link_tickets", {
      from: "LPF1-1",
      type: "blocks",
      to: "OT1-1",
    });
    expect((cross.structuredContent as Err).code).toBe("invalid_input");

    const un = await mcp.callTool("unlink_tickets", {
      from: "LPF1-1",
      type: "blocks",
      to: "LPF1-3",
    });
    expect(un.isError).toBeFalsy();
    const un2 = await mcp.callTool("unlink_tickets", {
      from: "LPF1-3",
      type: "blocks",
      to: "LPF1-1",
    });
    expect(un2.isError).toBeFalsy();
    const t = await mcp.callTool("get_ticket", { id: "LPF1-1" });
    expect(
      JSON.stringify((t.structuredContent as { links: unknown }).links),
    ).not.toContain("LPF1-3");
  });
});
