// `kb --version` (RFC-0005 §7, plan Phase 3): prints the version block, exit 0.
// Not a command: `run` calls this when the flag stands where a flag can stand.
import { Effect } from "effect";
import { contractVersion, version } from "../../client/index.ts";
import type { Ctx, OpenEffect } from "./context.ts";

export const printVersion = (ctx: Ctx, json: boolean): OpenEffect<void> =>
  Effect.gen(function* () {
    const {
      expected,
      stored,
      sqlite = { version: "unknown", pinned: false },
    } = yield* ctx.use((client) => client.schemaStatus({ sqlite: true }));
    ctx.emit(
      json,
      {
        kb: version,
        contract: contractVersion,
        schema: { expected, stored },
        sqlite,
      },
      () =>
        [
          `kb ${version}`,
          `contract ${contractVersion}`,
          `schema expected ${expected} stored ${stored}`,
          `sqlite ${sqlite.version} ${sqlite.pinned ? "pinned" : "not pinned"}`,
        ].join("\n"),
    );
  });
