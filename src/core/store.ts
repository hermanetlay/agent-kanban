import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Context, Layer } from "effect";

// Phase 0: values only; Phase 3 replaces StoreLiveWith with the RFC-0003 §6 startup order.

/** The store handle: directory and sqlite file. */
export class Store extends Context.Service<
  Store,
  { readonly file: string; readonly home: string }
>()("kb/Store") {}

/** KB_HOME ?? $XDG_DATA_HOME/kb ?? ~/.local/share/kb (RFC-0002). */
export const storeHome = (): string =>
  process.env.KB_HOME ??
  join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "kb");

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 options, Phase 3 pins them
type Any = any;

/** Phase-0 store layer: resolves the directory and opens nothing itself (SqliteLive is wired in layers.ts). */
export const StoreLiveWith = (_opts: Any = {}): Layer.Layer<Store> => {
  const home = storeHome();
  mkdirSync(home, { recursive: true });
  return Layer.succeed(Store, { home, file: join(home, "kb.sqlite") });
};

export const StoreLive: Layer.Layer<Store> = StoreLiveWith({});
