import { Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { DbBusy, DbCorrupt } from "./errors.ts";
import { CURRENT } from "./migrations.ts";
import { checkSchemaVersionWith } from "./schema-version.ts";

type SqlFailureLike = {
  readonly _tag?: string;
  readonly reason?: {
    readonly _tag?: string;
    readonly message?: string;
    readonly cause?: {
      readonly code?: unknown;
      readonly errno?: unknown;
      readonly message?: unknown;
    };
  };
};

const sqlFailureCode = (err: SqlFailureLike): unknown =>
  err.reason?.cause?.code ?? err.reason?.cause?.errno;

/** True for SQLITE_NOTADB / SQLITE_CORRUPT style failures. */
export const isSqliteCorruptError = (err: unknown): boolean => {
  const e = err as SqlFailureLike;
  if (!e || typeof e !== "object" || e._tag !== "SqlError") return false;
  const code = sqlFailureCode(e);
  if (typeof code === "string") {
    if (
      code === "SQLITE_NOTADB" ||
      code.startsWith("SQLITE_CORRUPT") ||
      code.startsWith("SQLITE_NOTADB")
    )
      return true;
  }
  if (typeof code === "number") {
    const base = code & 0xff;
    if (base === 11 || base === 26) return true;
  }
  const message = `${e.reason?.message ?? ""} ${
    typeof e.reason?.cause?.message === "string" ? e.reason.cause.message : ""
  }`;
  return /file is not a database|database disk image is malformed|malformed database schema/i.test(
    message,
  );
};

/** True for SQLITE_BUSY / SQLITE_LOCKED style failures. */
export const isSqliteBusyError = (err: unknown): boolean => {
  const e = err as SqlFailureLike;
  if (!e || typeof e !== "object" || e._tag !== "SqlError") return false;
  if (e.reason?._tag === "LockTimeoutError") return true;
  const code = sqlFailureCode(e);
  if (typeof code === "string") {
    if (code.startsWith("SQLITE_BUSY") || code.startsWith("SQLITE_LOCKED"))
      return true;
  }
  if (typeof code === "number") {
    const base = code & 0xff;
    if (base === 5 || base === 6) return true;
  }
  const message = `${e.reason?.message ?? ""} ${
    typeof e.reason?.cause?.message === "string" ? e.reason.cause.message : ""
  }`;
  return /database is locked|database table is locked/i.test(message);
};

const mapSqlErrors =
  (mapBusy: boolean) =>
  <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E | DbBusy | DbCorrupt, R> =>
    Effect.catch(
      effect,
      (err): Effect.Effect<never, E | DbBusy | DbCorrupt, never> => {
        const e = err as SqlFailureLike;
        if (e && typeof e === "object" && e._tag === "SqlError") {
          if (isSqliteCorruptError(err)) return Effect.fail(new DbCorrupt());
          if (mapBusy && isSqliteBusyError(err))
            return Effect.fail(new DbBusy());
          // Any other unexpected SQL failure is a defect (exit 1). Services catch
          // the constraint codes they expect inside the transaction.
          return Effect.die(err);
        }
        return Effect.fail(err as E);
      },
    );

/**
 * Transaction helper. Both methods resolve `SqlClient.SqlClient` when the request
 * runs, so `SqlClient` must stay in the layer's output context (`provideMerge`,
 * never `provide`) wherever `Db` is used; the `Exclude<R, SqlClient>` below only
 * records that the request body no longer needs to resolve it itself.
 */
export interface DbShape {
  read: <A, E, R>(
    eff: Effect.Effect<A, E, R>,
  ) => Effect.Effect<
    A,
    E | DbBusy | DbCorrupt,
    Exclude<R, SqlClient.SqlClient>
  >;
  write: <A, E, R>(
    eff: Effect.Effect<A, E, R>,
  ) => Effect.Effect<
    A,
    E | DbBusy | DbCorrupt,
    Exclude<R, SqlClient.SqlClient>
  >;
}

/**
 * Transaction helper (RFC-0003 §3): every write goes through `write`, every
 * multi-table read through `read`. The SqlClient is resolved when a request
 * runs, not when the layer is built (plan §3.2).
 */
export class Db extends Context.Service<Db, DbShape>()("kb/Db") {}

/**
 * Private marker provided around a `Db.read`/`Db.write` body while its
 * transaction (or read BEGIN) is open. Nested `Db` calls see it and run inline
 * instead of re-running the version check and opening a SAVEPOINT.
 */
class DbInTransaction extends Context.Service<DbInTransaction, true>()(
  "kb/Db/InTransaction",
) {}

const runDbRequest =
  (expectedVersion: number, mapBusy: boolean, begin: string) =>
  <A, E, R>(eff: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const active = yield* Effect.serviceOption(DbInTransaction);
      if (Option.isSome(active)) {
        // Nested call inside an open Db transaction: run the body directly.
        // Error mapping still applies here so failures escaping this nested
        // call are translated exactly as for a top-level request.
        return yield* mapSqlErrors(mapBusy)(eff);
      }
      const sql = yield* SqlClient.SqlClient;
      // Run the version check before BEGIN on the same connection so a stale
      // schema is reported before waiting on a lock (TC-VER-006). A migration
      // landing from another process in this narrow window is acceptable per
      // RFC-0003 §3 ("start by").
      yield* checkSchemaVersionWith(expectedVersion);
      return yield* sql
        .withTransaction(eff.pipe(Effect.provideService(DbInTransaction, true)))
        .pipe(Effect.provideService(SqlClient.BeginTransaction, begin));
    }).pipe(mapSqlErrors(mapBusy)) as unknown as Effect.Effect<
      A,
      E | DbBusy | DbCorrupt,
      Exclude<R, SqlClient.SqlClient>
    >;

export const DbLiveWith = (
  expectedVersion: number = CURRENT,
): Layer.Layer<Db> =>
  Layer.succeed(Db, {
    read: runDbRequest(expectedVersion, false, "BEGIN"),

    // Version check before BEGIN IMMEDIATE, per N4: reports schema mismatch
    // before the write lock is acquired; the tiny process race is accepted.
    write: runDbRequest(expectedVersion, true, "BEGIN IMMEDIATE"),
  });

export const DbLive: Layer.Layer<Db> = DbLiveWith(CURRENT);
