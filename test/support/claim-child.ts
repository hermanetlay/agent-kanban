// Child process for the claim race: one claim attempt, result as JSON on stdout.
// Usage: bun run test/support/claim-child.ts <db file> <ticket id> <holder>
import { Database } from "bun:sqlite";
import { Cause, Effect, Exit } from "effect";
import { effect } from "reylo/effect";
import { sqliteLibPath } from "../../scripts/sqlite-lib.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { claimTicket } from "../../src/queries/generated.ts";

if (process.platform === "darwin")
  Database.setCustomSQLite(process.env.KB_SQLITE_LIB ?? sqliteLibPath());

const [file = "", ticket = "", holder = ""] = process.argv.slice(2);

const exit = await Effect.runPromiseExit(
  effect(claimTicket, {
    ticket_id: ticket,
    holder,
    now: "2026-12-18T10:00:00Z",
  }).pipe(Effect.provide(SqliteLive(file))),
);

if (Exit.isSuccess(exit)) console.log(JSON.stringify({ won: true, holder }));
else {
  const err = Cause.squash(exit.cause) as {
    _tag?: string;
    reason?: { _tag?: string; cause?: { code?: string } };
  };
  console.log(
    JSON.stringify({
      won: false,
      holder,
      tag: err._tag,
      reason: err.reason?._tag,
      code: err.reason?.cause?.code,
    }),
  );
}
