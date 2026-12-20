import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Context, Duration, Effect, Layer, Schedule, Stream } from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";
import { Store } from "./store.ts";

/** A signal from the read-only polling connection (RFC-0003 §4, FR28). */
export type ChangesSignal = undefined;

export interface ChangesShape {
  /** Emits one signal per poll where `PRAGMA data_version` changed. */
  readonly stream: Stream.Stream<ChangesSignal, never, never>;
  /** Runs raw SQL on the Changes connection (exposed for tests, RFC-0003 §4). */
  readonly sql: <A extends object = Record<string, unknown>>(
    text: string,
    params?: ReadonlyArray<unknown>,
  ) => Effect.Effect<ReadonlyArray<A>, unknown, never>;
}

/** Change notifications over a second read-only connection (RFC-0003 §2). */
export class Changes extends Context.Service<Changes, ChangesShape>()(
  "kb/Changes",
) {}

/** Lifecycle events of the polling stream, for test instrumentation (no-op in production). */
export type ChangesPollEvent =
  | { readonly kind: "open" }
  | { readonly kind: "poll" }
  | { readonly kind: "close" }
  | { readonly kind: "error"; readonly error: unknown };

let observer: ((event: ChangesPollEvent) => void) | undefined;

/** Test hook: observes poll and connection lifecycle events of the polling stream. */
export const setChangesPollObserver = (
  next: ((event: ChangesPollEvent) => void) | undefined,
): void => {
  observer = next;
};

const emit = (event: ChangesPollEvent): void => {
  try {
    observer?.(event);
  } catch {
    // A test observer must never affect the core.
  }
};

const POLL_INTERVAL = "250 millis";

/** Opens a read-only Effect SQLite client on the store file. */
const openReadOnly = (filename: string) =>
  SqliteClient.make({
    filename,
    readonly: true,
    disableWAL: true,
    busyTimeout: Duration.seconds(2),
  }).pipe(Effect.provide(Reactivity.layer));

interface RawConnection {
  readonly unsafe: <A extends object>(
    sql: string,
    params?: ReadonlyArray<unknown>,
  ) => Effect.Effect<ReadonlyArray<A>, unknown, never>;
}

/** The driver's own error carries the readable SQLite message (e.g. readonly). */
const underlyingError = (error: unknown): unknown => {
  const cause = (error as { reason?: { cause?: unknown } } | null)?.reason
    ?.cause;
  return cause instanceof Error ? cause : error;
};

const readDataVersion = (conn: RawConnection) =>
  Effect.gen(function* () {
    const rows = yield* conn.unsafe<{ data_version: number }>(
      "PRAGMA data_version",
    );
    return rows[0]?.data_version ?? 0;
  });

/**
 * The polling stream owns its read-only connection: the connection is opened
 * when the stream starts and closed when its scope ends (the TUI closes).
 */
const changesStream = (filename: string): ChangesShape["stream"] =>
  Stream.unwrap(
    Effect.gen(function* () {
      const conn = yield* openReadOnly(filename);
      emit({ kind: "open" });
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => emit({ kind: "close" })),
      );
      yield* conn.unsafe("PRAGMA foreign_keys = ON");
      let last = yield* readDataVersion(conn);
      return Stream.fromSchedule(Schedule.spaced(POLL_INTERVAL)).pipe(
        Stream.mapEffect(() =>
          Effect.gen(function* () {
            const next = yield* readDataVersion(conn);
            emit({ kind: "poll" });
            const changed = next !== last;
            last = next;
            return changed;
          }).pipe(
            Effect.tapError((error) =>
              Effect.sync(() => emit({ kind: "error", error })),
            ),
            // A failed poll tick (for example SQLITE_BUSY) is reported to the
            // observer and skipped; polling resumes on the next tick so the
            // stream's declared `never` error type stays true.
            Effect.catch(() => Effect.succeed(false)),
          ),
        ),
        Stream.filter((changed) => changed),
        Stream.map((): ChangesSignal => undefined),
      );
    }),
  ) as unknown as ChangesShape["stream"];

export const ChangesLive: Layer.Layer<Changes, never, Store> = Layer.effect(
  Changes,
  Effect.gen(function* () {
    const store = yield* Store;
    const conn = yield* openReadOnly(store.file);
    yield* conn.unsafe("PRAGMA foreign_keys = ON");
    return {
      stream: changesStream(store.file),
      sql: <A extends object = Record<string, unknown>>(
        text: string,
        params?: ReadonlyArray<unknown>,
      ) =>
        conn
          .unsafe<A>(text, params)
          .pipe(Effect.catch((error) => Effect.fail(underlyingError(error)))),
    };
  }),
) as Layer.Layer<Changes, never, Store>;
