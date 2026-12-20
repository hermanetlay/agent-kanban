import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
const load = (p: string): Promise<any> => import(p);

const { contractSuite, makeLocalClient } = await load("../support/index.ts");
const { valid } = await load("./inputs.ts");

// TC-CON-001: one case for the built-in schema check plus one per operation
// with valid input, each on its own fresh F3 store through KanbanClient.local.
const cases = contractSuite(makeLocalClient, { valid });

describe("operations", () => {
  for (const c of cases) {
    test(`TC-CON-001 ${c.name}`, c.run);
  }

  test("TC-CON-015 The parity suite takes the client as a parameter", async () => {
    const { contractSuite } = await load("../support/adapters.ts");
    // contractSuite(make, inputs?) — first arg is a factory, not a baked-in client.
    expect(contractSuite.length).toBeGreaterThanOrEqual(1);
    expect(cases.length).toBe(1 + Object.keys(valid).length);
    // Check only the suite itself; adapters.ts contains other local-client helpers.
    expect(contractSuite.toString()).not.toMatch(/KanbanClient\.local/);
  });
});
