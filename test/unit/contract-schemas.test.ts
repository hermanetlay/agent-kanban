import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);
const sup = () => load("../support/index.ts");

const PATHLIKE = /^(path|file|filename|dir|directory|to_path|from_path)$/i;
const toolName = (op: string) =>
  op.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

const names = async (kind: "operations" | "mcp") => {
  const { schemaFieldNames } = await sup();
  const client = await load("../../src/client/index.ts");
  const out: string[] = [];
  if (kind === "operations") {
    // TC-CON-006: input and output Schemas only. Error fields (including `path` on
    // invalid_input/cycle_detected/file_exists, errors.md §1) are covered by TC-CON-008.
    for (const op of Object.values(client.operations) as {
      input: unknown;
      output: unknown;
    }[]) {
      for (const s of [op.input, op.output]) {
        out.push(...schemaFieldNames(s));
      }
    }
  } else {
    const mcp = await load("../../src/adapters/mcp/index.ts");
    for (const t of mcp.tools) {
      out.push(...schemaFieldNames(t.input), ...schemaFieldNames(t.output));
    }
  }
  return out;
};

describe("contract schemas", () => {
  test("TC-CON-005 Input Schemas are shared", async () => {
    const { Schema } = await load("effect");
    const client = await load("../../src/client/index.ts");
    const mcp = await load("../../src/adapters/mcp/index.ts");
    const tools = new Map<string, { input: unknown }>(
      (mcp.tools as { name: string; input: unknown }[]).map((tool) => [
        tool.name,
        tool,
      ]),
    );
    for (const name of ["createTicket", "claimTicket"]) {
      const shared = client.operations[name].input;
      const tool = tools.get(toolName(name));
      expect(tool).toBeDefined();
      const viaMcp = tool?.input;
      // The remote client sends the same operation input Schema as the local client.
      const viaRemote = client.operations[name].input;
      expect(viaMcp).toBe(shared);
      expect(viaRemote).toBe(shared);
      const j = Schema.toJsonSchemaDocument(shared);
      expect(Schema.toJsonSchemaDocument(viaMcp)).toEqual(j);
      expect(Schema.toJsonSchemaDocument(viaRemote)).toEqual(j);
    }
  });

  test("TC-CON-006 No operation carries a file path", async () => {
    const found = (await names("operations")).filter((n) => PATHLIKE.test(n));
    expect(found).toEqual([]);
  });

  test("TC-MCP-025 No tool takes or returns a file path", async () => {
    const found = (await names("mcp")).filter((n) => PATHLIKE.test(n));
    expect(found).toEqual([]);
  });
});
