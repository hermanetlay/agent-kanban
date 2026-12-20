import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub, Phase 3 implements the real transaction helper
type Any = any;

/**
 * Transaction helper (RFC-0003 §3): every write goes through `write`, every
 * multi-table read through `read`. The SqlClient is resolved when a request
 * runs, not when the layer is built (plan §3.2).
 */
export class Db extends Context.Service<
  Db,
  {
    read: <A, E, R>(
      eff: Effect.Effect<A, E, R>,
    ) => Effect.Effect<
      A,
      E,
      Exclude<R, import("effect/sql").SqlClient.SqlClient>
    >;
    write: <A, E, R>(
      eff: Effect.Effect<A, E, R>,
    ) => Effect.Effect<
      A,
      E,
      Exclude<R, import("effect/sql").SqlClient.SqlClient>
    >;
  }
>()("kb/Db") {}

export const DbLive: Layer.Layer<Db> = Layer.succeed(Db, {
  read: ((_eff: Any) => todo("Db.read")()) as Any,
  write: ((_eff: Any) => todo("Db.write")()) as Any,
});
