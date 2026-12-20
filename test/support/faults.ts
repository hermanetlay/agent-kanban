// Test layer for the fault hook (RFC-0003 §7.3). The core's `Faults` service has a
// no-op default layer; this one throws `InjectedFault` at a named point so the
// transaction rolls back. Point names: area.operation.after-step,
// e.g. tickets.create.after-ticket-insert.
import { Effect, Layer } from "effect";
import { loadCore } from "./core.ts";

// Marker string: scripts/check-release-build.ts searches the built executable for it.
export const FAULT_MARKER = "kb-test-fault-hook";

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

/** A layer providing the core's `Faults` service with a hook that fails at `point`. */
export const withFault = (point: string, opts: { nth?: number } = {}) =>
  Layer.unwrap(
    Effect.promise(async () => {
      const core = await loadCore();
      if (!core?.Faults) throw new Error("core Faults service not built yet");
      return Layer.succeed(core.Faults, makeFaultHook(point, opts.nth));
    }),
  );
