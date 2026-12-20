import { Effect, Layer } from "effect";
import { BoardsLive } from "./boards.ts";
import { ChangesLive } from "./changes.ts";
import { ClaimsLive } from "./claims.ts";
import { DbLive } from "./db.ts";
import { DoctorLive } from "./doctor.ts";
import { type Faults, FaultsNoop } from "./faults.ts";
import { LinksLive } from "./links.ts";
import { migrate } from "./migrations.ts";
import { QueryLive } from "./query.ts";
import { SqliteLive } from "./sqlite.ts";
import { Store, StoreLiveWith } from "./store.ts";
import { TagsLive } from "./tags.ts";
import { TicketsLive } from "./tickets.ts";

// Phase 0 wiring (RFC-0003 §6): every Live layer over StoreLive + DbLive,
// with the SqlClient opened on the store file and migrations applied.
// Phase 3 replaces the store open with the full startup order.

export interface CoreLiveWithOptions {
  expectedVersion?: number;
  faults?: Layer.Layer<Faults>;
}

// biome-ignore lint/suspicious/noExplicitAny: the merged core layer type; services are reached loosely in tests
type Any = any;

/** The full core layer, its version/fault options applied. */
export const CoreLiveWith = (opts: CoreLiveWithOptions = {}): Any => {
  const store = StoreLiveWith({ expectedVersion: opts.expectedVersion });
  // Resolve the file at build time from Store's env logic, then open it.
  // The migrate discard layer must receive provideMerge(SqliteLive) (verified
  // against Effect v4 layer semantics); the reverse order drops SqlClient.
  const sqlite = Layer.unwrap(
    Effect.gen(function* () {
      yield* Effect.yieldNow;
      const home =
        process.env.KB_HOME ??
        `${process.env.XDG_DATA_HOME ?? `${process.env.HOME}/.local/share`}/kb`;
      return Layer.effectDiscard(migrate).pipe(
        Layer.provideMerge(SqliteLive(`${home}/kb.sqlite`)),
      );
    }),
  );
  const services = Layer.mergeAll(
    BoardsLive,
    TicketsLive,
    TagsLive,
    LinksLive,
    ClaimsLive,
    QueryLive,
    DoctorLive,
    ChangesLive,
    DbLive,
    opts.faults ?? FaultsNoop,
    store,
  );
  return services.pipe(Layer.provideMerge(sqlite));
};

/** The default core layer. */
export const CoreLive: Any = CoreLiveWith({});
export { Store };
