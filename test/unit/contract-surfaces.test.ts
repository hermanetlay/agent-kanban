import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

type Surface = "M" | "C" | "T" | "R";
type Operation = { surfaces: readonly Surface[] };

const operations = async (): Promise<Record<string, Operation>> => {
  const client = await load("../../src/client/index.ts");
  return client.operations;
};

const toolName = (op: string) =>
  op.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const operationName = (tool: string) =>
  tool.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

const mcpTools = async () => {
  const mcp = await load("../../src/adapters/mcp/index.ts");
  return new Set<string>(
    (mcp.tools as { name: string }[]).map((tool) => tool.name),
  );
};

describe("contract surfaces", () => {
  test("TC-CON-004 Surfaces match the declared operation list", async () => {
    const declared = await operations();
    expect(declared).toBeDefined();
    const ops = Object.entries(declared);
    const cli = await load("../../src/adapters/cli/index.ts");
    const marked = (m: Surface) =>
      new Set(
        ops.filter(([, o]) => o.surfaces.includes(m)).map(([name]) => name),
      );
    const tools = await mcpTools();
    expect(tools.size).toBe(18);
    expect(tools).toEqual(new Set([...marked("M")].map(toolName)));
    const commands = new Set<string>(cli.commandOperations);
    for (const name of marked("C")) expect(commands.has(name)).toBe(true);
    const cliOnly = ops.filter(([, o]) => !o.surfaces.includes("M"));
    for (const [name] of cliOnly) expect(tools.has(toolName(name))).toBe(false);
  });

  test("TC-CON-016 doctor, schemaStatus, migrate, backup, restore, export are not remote operations", async () => {
    const declared = await operations();
    expect(declared).toBeDefined();
    const ops = Object.entries(declared);
    const tools = await mcpTools();
    const expected = new Set([
      ...[...tools].map(operationName),
      "exportTicket",
      "ticketTemplate",
      "createFromMarkdown",
      "updateFromMarkdown",
    ]);
    const remote = new Set(
      ops.filter(([, o]) => o.surfaces.includes("R")).map(([name]) => name),
    );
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
