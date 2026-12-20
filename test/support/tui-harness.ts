// The TUI test harness (RFC-0007 §8; OQ-51, decided 2026-12-20): it lives under test/,
// not in the TUI adapter. It drives the adapter's view model (`BoardView`, tui/state.ts),
// action queue (tui/actions.ts) and Changes feed (tui/changes.ts) of RFC-0007 §6 over
// `KanbanClient.local`, with no terminal. It must not read the store until `start()` or
// `load()`, so a test can seed the store and set `user_version` first.
import type { Layer } from "effect";
import type { TuiHarness } from "./adapters.ts";
import type { KbHome } from "./core.ts";

export interface MakeHarnessOptions {
  home: KbHome;
  env?: Record<string, string>;
  /** Replaces the `KanbanClient.local` layer. */
  layer?: Layer.Layer<unknown, unknown, unknown>;
}

/** Builds the harness over the TUI's view model and action queue. */
export const makeHarness = async (
  _opts: MakeHarnessOptions,
): Promise<TuiHarness> => {
  throw new Error(
    "test helper not built yet: makeHarness needs the TUI view model, action queue and Changes feed (src/adapters/tui/state.ts, actions.ts, changes.ts)",
  );
};
