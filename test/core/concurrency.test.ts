import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { BunServices } from "@effect/platform-bun";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { CoreLiveWith, Faults, Tickets } from "../../src/core/index.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import {
  expectError,
  Handle,
  rawSql,
  seedF2,
  setClock,
  snapshot,
  storeFile,
  T0,
  tmpKbHome,
  withCore,
} from "../support/index.ts";

// biome-ignore lint/suspicious/noExplicitAny: shapes of unbuilt core exports
type Any = any;

// `withCore({ fault })` dies at the fault point; to interrupt a write while it
// holds the transaction open, this builds the core with a `Faults` hook that
// blocks at `point` until the test intervenes.
const withBlockingFaultCore = async <A, E>(
  point: string,
  body: (started: Deferred.Deferred<void>) => Effect.Effect<A, E, Any>,
): Promise<A> => {
  const started = Effect.runSync(Deferred.make<void>());
  const gate = Effect.runSync(Deferred.make<void>());
  const kb = tmpKbHome();
  try {
    mkdirSync(kb.home, { recursive: true });
    const faults = Layer.succeed(Faults, {
      check: (p: string) =>
        p === point
          ? Effect.gen(function* () {
              yield* Deferred.succeed(started, undefined);
              yield* Deferred.await(gate);
            })
          : Effect.void,
    });
    const base = CoreLiveWith({ faults }).pipe(
      Layer.provide(BunServices.layer),
    );
    const own = SqliteLive(kb.file).pipe(Layer.provide(base));
    const handle = Layer.succeed(Handle, { kb, core: true });
    const layer = Layer.mergeAll(base, own, handle, TestClock.layer());
    return await Effect.runPromise(
      Effect.scoped(
        Effect.andThen(setClock(T0), body(started)).pipe(
          Effect.provide(layer),
        ) as Effect.Effect<A, never>,
      ),
    );
  } finally {
    kb.restore();
  }
};

describe("concurrency", () => {
  test("TC-CONC-011 a busy writer lock gives db_busy after 2 s", async () => {
    await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const other = new Database(yield* storeFile());
        other.run("BEGIN IMMEDIATE");
        try {
          const t0 = performance.now();
          yield* expectError(
            tickets.update({ id: "LPF1-1", title: "blocked" }),
            "db_busy",
            32,
          );
          const ms = performance.now() - t0;
          expect(ms).toBeGreaterThan(1800);
          expect(ms).toBeLessThan(4000);
          yield* tickets.get({ id: "LPF1-1" }); // reads still work
        } finally {
          other.run("ROLLBACK");
          other.close();
        }
        yield* tickets.update({ id: "LPF1-1", title: "now ok" });
      }),
    );
  }, 10_000);

  test("TC-CONC-012 an interrupted request rolls back", () =>
    withBlockingFaultCore("tickets.update.after-body", (started) =>
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        const fiber = yield* Effect.fork(
          tickets.update({ id: "LPF1-1", title: "never" }),
        );
        // The update is now inside its write transaction, holding the lock.
        yield* Deferred.await(started);
        yield* Fiber.interrupt(fiber);
        expect(yield* snapshot()).toEqual(before);
        const row = (yield* rawSql(
          "SELECT title FROM tickets WHERE id = 'LPF1-1'",
        )) as { title: string }[];
        expect(row[0]?.title).toBe("One");
        // The write lock was freed: another connection can write at once.
        const other = new Database(yield* storeFile());
        try {
          other.run("BEGIN IMMEDIATE");
          other.run("UPDATE tickets SET title = 'ok' WHERE id = 'LPF1-1'");
          other.run("COMMIT");
        } finally {
          if (other.inTransaction) other.run("ROLLBACK");
          other.close();
        }
        const after = (yield* rawSql(
          "SELECT title FROM tickets WHERE id = 'LPF1-1'",
        )) as { title: string }[];
        expect(after[0]?.title).toBe("ok");
      }),
    ));
});
