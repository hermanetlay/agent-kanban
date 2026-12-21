// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";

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
      const { KanbanClient } = await load("../../src/client/index.ts");
      if (!KanbanClient) throw new Error("KanbanClient is not built yet");
      await withCore(
        Effect.gen(function* () {
          yield* seedF2();
          yield* rawSql(`PRAGMA user_version = ${version}`);
          const client = (yield* KanbanClient) as any;
          const status = yield* client.schemaStatus();
          expect(status).toEqual({ stored: version, expected: 1, state });
        }).pipe(Effect.provide(KanbanClient.local)),
      );
    },
  );
});
