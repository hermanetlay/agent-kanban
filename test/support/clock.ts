import { Effect } from "effect";
import { TestClock } from "effect/testing";

/** The fixed start time of every core test (plan 1.2). */
export const T0 = "2026-12-18T10:00:00Z";

/**
 * Runs `effect` under a TestClock set to `at` (default T0). Pipeable:
 * `effect.pipe(withClock(T))`. Move time with `TestClock.adjust("40 minutes")`.
 */
export const withClock =
  (at: string = T0) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      yield* setClock(at);
      return yield* effect;
    }).pipe(Effect.provide(TestClock.layer()));

/** Sets the TestClock to `at`. Run inside a `TestClock` layer. */
export const setClock = (at: string = T0) => TestClock.setTime(Date.parse(at));
