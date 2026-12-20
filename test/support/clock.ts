import { TestClock } from "effect/testing";

/** The fixed start time of every core test (plan 1.2). */
export const T0 = "2026-12-18T10:00:00Z";

/** The TestClock layer. `withCore` also sets it to `at` (default T0) before the body runs. Move time with `TestClock.adjust("40 minutes")`. */
export const withClock = (_at: string = T0) => TestClock.layer();

/** Sets the TestClock to `at`. Run inside a `withClock` layer. */
export const setClock = (at: string = T0) => TestClock.setTime(Date.parse(at));
