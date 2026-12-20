import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Tickets } from "../../src/core/index.ts";
import { seedF1, withCore } from "../support/index.ts";

describe("revisions", () => {
  test("TC-REV-001 a new ticket has rev 1", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const t = yield* tickets.create({ title: "Fix login" });
        expect(t.rev).toBe(1);
      }),
    ));
});
