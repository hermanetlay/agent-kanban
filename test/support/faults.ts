// Test layer for the fault hook (RFC-0003 §7.1). The core's `Faults` service has a
// no-op default layer; this one throws `InjectedFault` at a named point so the
// transaction rolls back. Point names: area.operation.after-step,
// e.g. tickets.create.after-ticket-insert.
import { Effect, Layer } from "effect";

// Marker string: scripts/check-release-build.ts searches the built executable for it.
export const FAULT_MARKER = "kb-test-fault-hook";

/** A fault point name, or a point with the call number to fail on (default: the first). */
export type FaultSpec = string | { point: string; nth?: number };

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

/**
 * A layer providing the core's `Faults` service with a hook that fails at `point`.
 * Pass it through `withCore(body, { fault: point })`, which builds the core with
 * `CoreLiveWith({ faults })` replacing the no-op layer; a single operation's Effect
 * cannot be given a layer after the services are built.
 */
export const withFault = (
  point: string,
  opts: { nth?: number } = {},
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
      return Layer.succeed(core.Faults, makeFaultHook(point, opts.nth));
    }),
  );
};
