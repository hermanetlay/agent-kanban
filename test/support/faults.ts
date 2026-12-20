// Test layer for the fault hook (RFC-0003 §7.1). The core's `Faults` service has a
// no-op default layer; this one throws `InjectedFault` at a named point so the
// transaction rolls back. Point names: area.operation.after-step,
// e.g. tickets.create.after-ticket-insert.
import { Deferred, Effect, Layer } from "effect";

// Marker string: scripts/check-release-build.ts searches the built executable for it.
export const FAULT_MARKER = "kb-test-fault-hook";

/**
 * Holds a write open inside its transaction (OQ-49): when `point` is reached the hook
 * completes `started`, then waits for `release`. Make one with `makeFaultGate()`.
 */
export interface FaultGate {
  started: Deferred.Deferred<void>;
  release: Deferred.Deferred<void>;
}

/** A new, unopened gate for `withCore(body, { fault: { point, gate } })`. */
export const makeFaultGate = (): FaultGate => ({
  started: Effect.runSync(Deferred.make<void>()),
  release: Effect.runSync(Deferred.make<void>()),
});

/**
 * A fault point name, or a point with the call number to fail on (default: the first),
 * or a point with a gate, which blocks there instead of failing.
 */
export type FaultSpec =
  string | { point: string; nth?: number } | { point: string; gate: FaultGate };

export class InjectedFault extends Error {
  readonly _tag = "InjectedFault";
  constructor(readonly point: string) {
    super(`${FAULT_MARKER}: injected fault at ${point}`);
  }
}

export interface FaultHook {
  check: (point: string) => Effect.Effect<void>;
}

/** A hook that dies with `InjectedFault` the `nth` (default 1st) time `point` is checked. */
export const makeFaultHook = (point: string, nth = 1): FaultHook => {
  let seen = 0;
  return {
    check: (p) =>
      p === point && ++seen === nth
        ? Effect.die(new InjectedFault(point))
        : Effect.void,
  };
};

/** A hook that signals `gate.started` and waits on `gate.release` each time `point` is checked. */
export const makeGatedFaultHook = (
  point: string,
  gate: FaultGate,
): FaultHook => ({
  check: (p) =>
    p === point
      ? Effect.andThen(
          Deferred.succeed(gate.started, undefined),
          Deferred.await(gate.release),
        )
      : Effect.void,
});

/**
 * A layer providing the core's `Faults` service with a hook that fails at `point`
 * (or, with `gate`, blocks there).
 * Pass it through `withCore(body, { fault: point })`, which builds the core with
 * `CoreLiveWith({ faults })` replacing the no-op layer; a single operation's Effect
 * cannot be given a layer after the services are built.
 */
export const withFault = (
  point: string,
  opts: { nth?: number; gate?: FaultGate } = {},
): Layer.Layer<unknown> => {
  if (
    opts === null ||
    typeof opts !== "object" ||
    typeof (opts as { nth?: unknown }).nth === "function"
  ) {
    throw new Error(
      "withFault(point, { nth }?) returns a Faults layer; use withCore(body, { fault: point }) instead of calling withFault(point, action)",
    );
  }
  return Layer.unwrap(
    Effect.promise(async () => {
      const { loadCore } = await import("./core.ts");
      const core = await loadCore();
      if (!core?.Faults) throw new Error("core Faults service not built yet");
      return Layer.succeed(
        core.Faults,
        opts.gate
          ? makeGatedFaultHook(point, opts.gate)
          : makeFaultHook(point, opts.nth),
      );
    }),
  );
};
