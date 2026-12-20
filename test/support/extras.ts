// Helpers the tests import that plan section 1.2 does not list. Each is a stub or a thin
// wrapper: it works where it only needs the store handle, and it fails with "not built yet"
// where it needs a hook the core, the adapters or the harness do not have. Fill them in as
// the code appears. The comment on each says what it must do.

import { expect } from "bun:test";
import { Effect, Exit, Layer } from "effect";
import { Handle } from "./core.ts";
import { FAULT_MARKER } from "./faults.ts";

// biome-ignore lint/suspicious/noExplicitAny: shapes of unbuilt modules
type Any = any;

const notBuilt = (what: string) =>
  new Error(`test helper not built yet: ${what}`);

/** The store file (`<KB_HOME>/kb.sqlite`) of the test's `Handle`. */
export const storeFile = () =>
  Effect.gen(function* () {
    return (yield* Handle).kb.file;
  });

/** The store directory (`KB_HOME`) of the test's `Handle`. */
export const storeDir = () =>
  Effect.gen(function* () {
    return (yield* Handle).kb.home;
  });

/** Runs `effect` and expects it to fail with the injected fault (a defect from `withFault`). Returns the exit. */
export const expectFault = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(effect);
    expect(Exit.isFailure(exit)).toBe(true);
    expect(JSON.stringify(exit)).toContain(FAULT_MARKER);
    return exit;
  });

/**
 * Counts the polls of `Changes` (RFC-0003 §3) and tells when its connection closes.
 * Returns `{count(), connectionClosed(), errors()}`, each an Effect.
 * Needs a poll hook in `Changes`, which does not exist yet.
 */
export const pollCounter = () =>
  Effect.die(
    notBuilt("pollCounter needs a poll hook in Changes"),
  ) as Effect.Effect<{
    count: () => Effect.Effect<number>;
    connectionClosed: () => Effect.Effect<boolean>;
    errors: () => Effect.Effect<unknown[]>;
  }>;

/**
 * Runs `effect` on a core that expects schema version `n`, over the store at `file`.
 * Needs `CoreLive` to take an expected version (`withCore` option `expectedVersion`).
 */
export const withExpectedVersion = <A, E, R>(
  _n: number,
  _file: string,
  _effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.die(
    notBuilt(
      "withExpectedVersion needs an expected-version option in CoreLive",
    ),
  );

/** Opens a core over an existing store home and returns it (`{client, db, boards, tickets, doctor, ...}`). */
export const openCore = async (_home: Any): Promise<Any> => {
  throw notBuilt("openCore needs src/core/index.ts CoreLive");
};

/** Runs raw SQL with foreign keys switched off for the statement, for rows the services cannot make. */
export const rawFkOff = async (
  _sql: string,
  _params?: unknown[],
): Promise<Any> => {
  throw notBuilt("rawFkOff needs a raw connection on the test store");
};

/** Seeds a store with `seed` (for example `seedF2`) and returns the path of a copy of its file. */
export const copyStore = async (
  _seed: () => Effect.Effect<Any, Any, Any>,
): Promise<string> => {
  throw notBuilt("copyStore needs withCore to expose the store file");
};

/** A client layer whose operations all die, for the unexpected-error cases. */
export const dyingClientLayer: Layer.Layer<never> = Layer.effectDiscard(
  Effect.die(notBuilt("dyingClientLayer needs the KanbanClient service")),
);

/** An MCP server whose handler dies, with stderr captured through `onStderr`. */
export const withMcpDefect = async (
  _opts: { onStderr: (s: string) => void },
  _body: (mcp: Any) => Promise<void>,
): Promise<void> => {
  throw notBuilt("withMcpDefect needs the MCP server");
};

/**
 * Returns `{home, args, env}` that makes the CLI fail with `code` (the exit code table of
 * errors.md). Each code needs its own fixture (a claimed ticket, a cycle, a corrupt file...).
 */
export const errorCases = async (
  _code: string,
): Promise<{
  home: Any;
  args: string[];
  env: Record<string, string>;
}> => {
  throw notBuilt("errorCases needs a trigger for each error code");
};
