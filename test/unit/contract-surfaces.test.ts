import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const mcpTools = async () => {
  const mcp = await load("../../src/adapters/mcp/index.ts");
  return new Set<string>(mcp.toolNames);
};

describe("contract surfaces", () => {
  test("TC-CON-004 Surfaces match the declared operation list", async () => {
    const client = await load("../../src/client/index.ts");
    const cli = await load("../../src/adapters/cli/index.ts");
    const ops: { name: string; surfaces: string }[] = client.operationTable;
    const marked = (m: string) =>
      new Set(ops.filter((o) => o.surfaces.includes(m)).map((o) => o.name));
    const tools = await mcpTools();
    expect(tools.size).toBe(18);
    expect(tools).toEqual(marked("M"));
    const commands = new Set<string>(cli.commandOperations);
    for (const name of marked("C")) expect(commands.has(name)).toBe(true);
    const cliOnly = ops.filter((o) => !o.surfaces.includes("M"));
    for (const o of cliOnly) expect(tools.has(o.name)).toBe(false);
  });

  test("TC-CON-016 doctor, schemaStatus, migrate, backup, restore, export are not remote operations", async () => {
    const client = await load("../../src/client/index.ts");
    const expected = new Set([
      ...(await mcpTools()),
      "exportTicket",
      "ticketTemplate",
      "createFromMarkdown",
      "updateFromMarkdown",
    ]);
    const remote = new Set<string>(client.remoteOperations);
    expect(remote).toEqual(expected);
    for (const n of [
      "doctor",
      "schemaStatus",
      "migrate",
      "backup",
      "restore",
      "export",
    ]) {
      expect(remote.has(n)).toBe(false);
    }
  });
});
