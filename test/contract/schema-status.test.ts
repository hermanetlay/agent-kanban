import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);
const sup = () => load("../support/index.ts");

describe("schemaStatus", () => {
  test.each([
    [0, "outdated"],
    [2, "too_new"],
  ])(
    "TC-CON-009 schemaStatus runs when versions differ (user_version %i)",
    async (version, state) => {
      const { withCore, seedF2, rawSql } = await sup();
      await withCore(async (core: any) => {
        await seedF2();
        await rawSql(`PRAGMA user_version = ${version}`);
        const status = await core.client.schemaStatus();
        expect(status).toEqual({ stored: version, expected: 1, state });
      });
    },
  );
});
