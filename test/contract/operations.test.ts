import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
const load = (p: string): Promise<any> => import(p);

describe("operations", () => {
  test("TC-CON-001 Every operation has a success case through KanbanClient.local", async () => {
    const { contractSuite, makeLocalClient } = await load(
      "../support/index.ts",
    );
    const { valid } = await load("./inputs.ts");

    // Each case runs on its own fresh F3 store (B38), with a disposable runtime.
    const cases = contractSuite(makeLocalClient, { valid });
    const failed: string[] = [];
    for (const c of cases) {
      try {
        await c.run();
      } catch (e) {
        failed.push(`${c.name}: ${(e as Error).message}`);
      }
    }
    expect(failed).toEqual([]);
  });

  test("TC-CON-015 The parity suite takes the client as a parameter", async () => {
    const { contractSuite } = await load("../support/adapters.ts");
    // contractSuite(make, inputs?) — first arg is a factory, not a baked-in client.
    expect(contractSuite.length).toBeGreaterThanOrEqual(1);
    // Check only the suite itself; adapters.ts contains other local-client helpers.
    expect(contractSuite.toString()).not.toMatch(/KanbanClient\.local/);
  });
});
