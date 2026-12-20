import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { Deferred, Effect, Fiber } from "effect";
import { Tickets } from "../../src/core/index.ts";
import {
  expectError,
  rawSql,
  seedF2,
  storeFile,
  withCore,
} from "../support/index.ts";

describe("concurrency", () => {
  test("TC-CONC-011 a busy writer lock gives db_busy after 2 s", async () => {
    await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const other = new Database(yield* storeFile());
        other.run("BEGIN IMMEDIATE");
        try {
          const t0 = performance.now();
          yield* expectError(
            Tickets.update("LPF1-1", { title: "blocked" }),
            "db_busy",
            32,
          );
          const ms = performance.now() - t0;
          expect(ms).toBeGreaterThan(1800);
          expect(ms).toBeLessThan(4000);
          yield* Tickets.get("LPF1-1"); // reads still work
        } finally {
          other.run("ROLLBACK");
          other.close();
        }
        yield* Tickets.update("LPF1-1", { title: "now ok" });
      }),
    );
  }, 10_000);

  test("TC-CONC-012 an interrupted request rolls back", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const started = yield* Deferred.make<void>();
        const gate = yield* Deferred.make<void>();
        const fiber = yield* Effect.fork(
          Tickets.update("LPF1-1", { title: "never" }).pipe(
            Effect.tap(() => Deferred.succeed(started, undefined)),
            Effect.tap(() => Deferred.await(gate)),
          ),
        );
        yield* Fiber.interrupt(fiber);
        const row = yield* rawSql(
          "SELECT title FROM tickets WHERE id = 'LPF1-1'",
        );
        expect(row[0].title).not.toBe("never");
        const other = new Database(yield* storeFile());
        other.run("UPDATE tickets SET title = 'ok' WHERE id = 'LPF1-1'");
        other.close();
      }),
    ));
});
