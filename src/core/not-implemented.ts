// biome-ignore-all lint/suspicious/noExplicitAny: Phase-0 stub helper
import { Effect } from "effect";

// Phase-0 stubs (core implementation plan): a stub fails as a defect that names itself.
export class NotImplemented extends Error {
  constructor(what: string) {
    super(`not implemented: ${what}`);
  }
}

export const todo =
  (what: string) =>
  (..._args: any[]): Effect.Effect<never, never, never> =>
    Effect.die(new NotImplemented(what));
