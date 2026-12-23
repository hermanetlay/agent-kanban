import { Layer } from "effect";
import { BoardsLive } from "./boards.ts";
import { ClaimsLive } from "./claims.ts";
import { DbLiveWith } from "./db.ts";
import { type Faults, FaultsNoop } from "./faults.ts";
import { LinksLive } from "./links.ts";
import { CURRENT } from "./migrations.ts";
import { QueryLive } from "./query.ts";
import { type StoreLiveOptions, StoreLiveWith } from "./store.ts";
import { TagsLive } from "./tags.ts";
import { TicketsLive } from "./tickets.ts";

export interface CoreLiveWithOptions
  extends Pick<StoreLiveOptions, "expectedVersion" | "trace"> {
  faults?: Layer.Layer<Faults>;
}

// biome-ignore lint/suspicious/noExplicitAny: the merged core layer type; services are reached loosely in tests
type Any = any;

/**
 * The full core layer, its version/fault options applied (RFC-0003 §6).
 * StoreLiveWith opens the SqlClient with the full startup order and provides
 * Store plus SqlClient to every service in the same layer.
 *
 * Keep `SqlClient` in the output context (`provideMerge`, never `provide`):
 * `Db.read`/`Db.write` resolve `SqlClient.SqlClient` at call time, so removing
 * it from the context produces a runtime missing-service defect.
 */
export const CoreLiveWith = (opts: CoreLiveWithOptions = {}): Any => {
  const expectedVersion = opts.expectedVersion ?? CURRENT;
  const sqlite = StoreLiveWith({
    expectedVersion,
    ...(opts.trace ? { trace: opts.trace } : {}),
  });
  const services = Layer.mergeAll(
    BoardsLive,
    TicketsLive,
    TagsLive,
    LinksLive,
    ClaimsLive,
    QueryLive,
    DbLiveWith(expectedVersion),
    opts.faults ?? FaultsNoop,
  );
  return services.pipe(Layer.provideMerge(sqlite));
};

/** The default core layer. */
export const CoreLive: Any = CoreLiveWith({});
