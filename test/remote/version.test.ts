import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const sup = () => load("../support/index.ts");

describe("kb serve version check", () => {
  test.each([
    [0, "schema_outdated", 30],
    [2, "schema_too_new", 31],
  ])(
    "TC-VER-012 kb serve refuses to start on a schema mismatch (user_version %i)",
    async (v, code, exit) => {
      const { withCore, seedF2, rawSql, dbSnapshot, withServe, expectError } =
        await sup();
      await withCore(async () => {
        await seedF2();
        await rawSql(`PRAGMA user_version = ${v}`);
        const before = await dbSnapshot();
        const err = await expectError(withServe({ port: 0 }), code, exit);
        expect(err.stored).toBe(v);
        expect(err.expected).toBe(1);
        expect(String(err.message)).toContain(String(v));
        expect(await dbSnapshot()).toEqual(before);
      });
    },
  );
});
