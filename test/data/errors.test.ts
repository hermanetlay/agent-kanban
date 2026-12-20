import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { effect } from "reylo/effect";
import { claimTicket } from "../../src/queries/generated.ts";
import { seedF2, T0, withCore } from "../support/index.ts";

describe("sql errors", () => {
  test("TC-DATA-032 a constraint failure reaches us as SqlError with the SQLite code", async () => {
    const err = await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const claim = effect(claimTicket, {
          ticket_id: "LPF1-1",
          holder: "agent-a",
          now: T0,
        });
        yield* claim;
        return yield* Effect.flip(claim);
      }),
    );
    const e = err as {
      _tag: string;
      reason: { _tag: string; cause: { code: string } };
    };
    expect(e._tag).toBe("SqlError");
    expect(e.reason._tag).toBe("ConstraintError");
    expect(e.reason.cause.code).toBe("SQLITE_CONSTRAINT_PRIMARYKEY");
  });
});
