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

/**
 * True when `err` is a SQLite constraint failure matching one of `codes`
 * (string SQLITE_CONSTRAINT_* codes, prefix match) or `errnos` (numeric
 * extras) — or, when no code/errno was reported, `messagePattern` if given.
 */
export const isSqliteConstraint = (
  err: unknown,
  codes: string | readonly string[],
  errnos: number | readonly number[] = [],
  messagePattern?: RegExp,
): boolean => {
  const e = err as SqlFailureLike;
  if (!e || typeof e !== "object" || e._tag !== "SqlError") return false;
  if (e.reason?._tag !== "ConstraintError") return false;
  const actual = sqlFailureCode(e);
  if (typeof actual === "string") {
    const wanted = typeof codes === "string" ? [codes] : codes;
    return wanted.some((code) => actual.startsWith(code));
  }
  if (typeof actual === "number") {
    const wanted = typeof errnos === "number" ? [errnos] : errnos;
    return wanted.includes(actual) || wanted.includes(actual & 0xff);
  }
  if (messagePattern === undefined) return false;
  const message = `${e.reason?.message ?? ""} ${
    typeof e.reason?.cause?.message === "string" ? e.reason.cause.message : ""
  }`;
  return messagePattern.test(message);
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
 *
 * A nested `Db.read`/`Db.write` joins the open transaction: it runs no version
 * check and opens no savepoint, and a failure inside it is not rolled back
 * separately. A service that catches such an error must fail the outer request
 * or undo its own writes.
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

type DbMode = "read" | "write";

/**
 * Private marker provided around a `Db.read`/`Db.write` body while its
 * transaction (or read BEGIN) is open. Nested `Db` calls see it and run inline
 * instead of re-running the version check and opening a SAVEPOINT. The mode
 * records the open transaction: a nested `Db.write` inside a `Db.read` dies
 * rather than upgrading a deferred read transaction.
 *
 * Forked fibers inherit this marker; a fiber that outlives the request would
 * run later `Db` calls inline, outside any transaction. Services must not fork
 * within `Db`.
 */
class DbInTransaction extends Context.Service<DbInTransaction, DbMode>()(
  "kb/Db/InTransaction",
) {}

const runDbRequest =
  (expectedVersion: number, mode: DbMode) =>
  <A, E, R>(eff: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const active = yield* Effect.serviceOption(DbInTransaction);
      if (Option.isSome(active)) {
        // Nested call inside an open Db transaction: run the body directly.
        // Error mapping still applies here so failures escaping this nested
        // call are translated exactly as for a top-level request.
        if (mode === "write" && active.value === "read") {
          return yield* Effect.die(new Error("Db.write called inside Db.read"));
        }
        return yield* mapSqlErrors(mode === "write")(eff);
      }
      const sql = yield* SqlClient.SqlClient;
      // Run the version check before BEGIN on the same connection so a stale
      // schema is reported before waiting on a lock (TC-VER-006). A migration
      // landing from another process in this narrow window is acceptable per
      // RFC-0003 §3 ("start by").
      yield* checkSchemaVersionWith(expectedVersion);
      if (mode === "write") {
        // RFC-0003 §3 / plan Phase 3d: top-level writes wait at most 2 s for
        // the write lock, whatever busy timeout the request's SqlClient has.
        yield* sql.unsafe("PRAGMA busy_timeout = 2000");
      }
      return yield* sql
        .withTransaction(eff.pipe(Effect.provideService(DbInTransaction, mode)))
        .pipe(
          Effect.provideService(
            SqlClient.BeginTransaction,
            mode === "write" ? "BEGIN IMMEDIATE" : "BEGIN",
          ),
        );
    }).pipe(mapSqlErrors(mode === "write")) as unknown as Effect.Effect<
      A,
      E | DbBusy | DbCorrupt,
      Exclude<R, SqlClient.SqlClient>
    >;

export const DbLiveWith = (
  expectedVersion: number = CURRENT,
): Layer.Layer<Db> =>
  Layer.succeed(Db, {
    read: runDbRequest(expectedVersion, "read"),

    // Version check before BEGIN IMMEDIATE, per N4: reports schema mismatch
    // before the write lock is acquired; the tiny process race is accepted.
    write: runDbRequest(expectedVersion, "write"),
  });

export const DbLive: Layer.Layer<Db> = DbLiveWith(CURRENT);
