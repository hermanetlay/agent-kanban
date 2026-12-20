import { Context, Effect, Layer } from "effect";

/** Fault-injection hook (RFC-0003 §7.1): `check` at named points inside transactions. */
export class Faults extends Context.Service<
  Faults,
  { check: (point: string) => Effect.Effect<void> }
>()("kb/Faults") {}

/** The release/no-op layer: checks do nothing. */
export const FaultsNoop: Layer.Layer<Faults> = Layer.succeed(Faults, {
  check: () => Effect.void,
});
