import { expect, test } from "bun:test";
import { seedF2, withMcp } from "../../support/index.ts";

for (const [version, code] of [
  [0, "schema_outdated"],
  [2, "schema_too_new"],
] as const) {
  test(`TC-MCP-022 a schema mismatch does not stop the server (user_version ${version})`, async () => {
    const store = await seedF2();
    await withMcp(
      { store, userVersion: version, env: { KB_BOARD: "LPF1" } },
      async (mcp) => {
        const tools = await mcp.listTools();
        expect(tools).toHaveLength(18);
        for (const [tool, input] of [
          ["list_tickets", {}],
          ["get_ticket", { id: "LPF1-1" }],
          ["next_ticket", { column: "todo" }],
        ] as const) {
          const r = await mcp.callTool(tool, input);
          expect(r.isError, tool).toBe(true);
          const e = r.structuredContent as {
            code: string;
            message: string;
            stored: number;
            expected: number;
          };
          expect(e.code).toBe(code);
          expect(e.stored).toBe(version);
          expect(e.expected).toBe(1);
          expect(e.message).toMatch(new RegExp(`\\b${version}\\b`));
          expect(e.message).toMatch(/\b1\b/);
        }
      },
    );
  });
}
