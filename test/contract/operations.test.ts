import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);
const sup = () => load("../support/index.ts");

describe("operations", () => {
  test("TC-CON-001 Every operation has a success case through KanbanClient.local", async () => {
    const { contractSuite, withCore, seedF3 } = await sup();
    const { KanbanClient } = await load("../../src/client/index.ts");
    const inputs = await load("./inputs.ts");
    await withCore(async () => {
      await seedF3();
      const results = await contractSuite(KanbanClient.local, inputs);
      expect(results.failed).toEqual([]);
    });
  });

  test("TC-CON-015 The parity suite takes the client as a parameter", async () => {
    const { contractSuite } = await sup();
    const { KanbanClient } = await load("../../src/client/index.ts");
    expect(contractSuite.length).toBeGreaterThanOrEqual(1);
    expect(typeof contractSuite(KanbanClient.local)).not.toBe("undefined");
    const text = readFileSync(
      new URL("../support/contract-suite.ts", import.meta.url),
      "utf8",
    );
    expect(text).not.toMatch(/KanbanClient\.local/);
  });
});
