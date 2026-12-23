import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Context, Duration, Effect, Layer, Schedule } from "effect";
import { SqlClient } from "effect/sql";
import pinnedSqliteVersionText from "../../sqlite.version" with {
  type: "text",
};
import { isSqliteBusyError, isSqliteCorruptError } from "./db.ts";
import {
  cacheDir,
  type EmbeddedFile,
  extractEmbeddedSqlite,
} from "./embedded-sqlite.ts";
import { DbBusy, SqliteUnsupported } from "./errors.ts";
import { CURRENT, migrate } from "./migrations.ts";
import { checkSchemaVersionWith, ForeignFile } from "./schema-version.ts";

/** The store handle: directory and sqlite file. */
export class Store extends Context.Service<
  Store,
  { readonly file: string; readonly home: string }
>()("kb/Store") {}

/** KB_HOME, else $XDG_DATA_HOME/kb, else ~/.local/share/kb. An empty variable is not set. */
export const storeHome = (): string =>
  process.env.KB_HOME ||
  join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "kb");

export interface StoreLiveOptions {
  readonly trace?: (step: string) => Effect.Effect<void>;
  readonly loadSqlite?: () => Effect.Effect<{ readonly version: string }>;
  readonly expectedVersion?: number;
}

const MIN_SQLITE = "3.37.0";

const pinnedVersion = /^version=(.+)$/m
  .exec(pinnedSqliteVersionText)?.[1]
  ?.trim();

/**
 * True when running inside a `bun build --compile` executable. Bun serves source
 * files from its virtual `/$bunfs` root there, so source-tree paths do not exist.
 */
const isExecutableBuild = (): boolean => import.meta.dir.startsWith("/$bunfs");

/**
 * The compiled macOS executable (RFC-0002 §7) carries libsqlite3.dylib, added by
 * scripts/build.ts. It is extracted to the cache directory and that path is returned;
 * undefined when the executable has no embedded library or extraction fails.
 */
const executableSqliteLibrary = (): Promise<string | undefined> =>
  extractEmbeddedSqlite({
    files: Bun.embeddedFiles as unknown as ReadonlyArray<EmbeddedFile>,
    dir: cacheDir(),
    version: pinnedVersion ?? "unknown",
  }).catch(() => undefined);

const compareVersions = (a: string, b: string): number => {
  const pa = a.split(".").map((x) => Number(x) || 0);
  const pb = b.split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const requiredForLoad = (): string =>
  isExecutableBuild() && process.platform === "darwin"
    ? (pinnedVersion ?? MIN_SQLITE)
    : MIN_SQLITE;

const setCustomSqlite = (lib: string): Effect.Effect<void, SqliteUnsupported> =>
  Effect.try({
    try: () => Database.setCustomSQLite(lib),
    catch: () =>
      new SqliteUnsupported({
        found: "unavailable",
        required: requiredForLoad(),
      }),
  });

const readSqliteVersion = (): Effect.Effect<
  { readonly version: string },
  SqliteUnsupported
> =>
  Effect.try({
    try: () => {
      const db = new Database(":memory:");
      try {
        const row = db.query("select sqlite_version() as v").get() as {
          v?: string;
        } | null;
        return { version: row?.v ?? "" };
      } finally {
        db.close();
      }
    },
    catch: () =>
      new SqliteUnsupported({
        found: "unavailable",
        required: requiredForLoad(),
      }),
  });

const defaultLoadSqlite = (): Effect.Effect<
  { readonly version: string },
  SqliteUnsupported
> =>
  Effect.gen(function* () {
    const lib = process.env.KB_SQLITE_LIB;
    const hasLib = lib !== undefined && lib.length > 0;
    if (hasLib) {
      // setCustomSQLite is macOS-only; Linux keeps Bun's built-in SQLite.
      if (process.platform === "darwin") yield* setCustomSqlite(lib);
    } else if (isExecutableBuild() && process.platform === "darwin") {
      const embedded = yield* Effect.promise(executableSqliteLibrary);
      if (embedded === undefined) {
        return yield* new SqliteUnsupported({
          found: "unavailable",
          required: pinnedVersion ?? MIN_SQLITE,
        });
      }
      yield* setCustomSqlite(embedded);
    } else if (!isExecutableBuild()) {
      // RFC-0002 §7 source builds: use the SQLite library already loaded
      // (system or test preload) if it meets the minimum, and warn that it is
      // not the pinned library.
      yield* Effect.logWarning(
        `KB_SQLITE_LIB is not set: using the SQLite library already loaded, which is not the pinned library ${pinnedVersion ?? "from sqlite.version"}. Set KB_SQLITE_LIB to the pinned library to silence this warning.`,
      );
    }
    return yield* readSqliteVersion();
  });

const checkSqliteVersion = (version: string) =>
  Effect.gen(function* () {
    if (compareVersions(version, MIN_SQLITE) < 0) {
      return yield* new SqliteUnsupported({
        found: version,
        required: MIN_SQLITE,
      });
    }
    // The exact pin is a macOS executable-build rule (RFC-0002 §7); source
    // builds accept any library at or above the minimum.
    if (
      isExecutableBuild() &&
      process.platform === "darwin" &&
      pinnedVersion !== undefined &&
      compareVersions(version, pinnedVersion) !== 0
    ) {
      return yield* new SqliteUnsupported({
        found: version,
        required: pinnedVersion,
      });
    }
  });

/**
 * Whose file is open, read in one statement so that it is one look. The version number
 * alone does not say: many programs count from 1. Our stores have `board_id_counters`,
 * since the first migration.
 *
 * `new` has nothing in it, not even a version: startup fills it. `current` is a store of
 * the expected version. Startup never writes to the others: `other`, an older or newer
 * store or a corrupt file, and `foreign`, a file of another program.
 */
const lookAtStore = (expectedVersion: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const [row] = yield* sql.unsafe<{
      version: number;
      things: number;
      ours: number;
    }>(
      "select user_version as version, count(name) as things, count(case when type = 'table' and name = 'board_id_counters' then 1 end) as ours from pragma_user_version left join sqlite_master",
    );
    const { version, things, ours } = row as NonNullable<typeof row>;
    if (ours > 0) return version === expectedVersion ? "current" : "other";
    return version === 0 && things === 0 ? "new" : "foreign";
  }).pipe(
    Effect.catch((err) =>
      isSqliteCorruptError(err)
        ? Effect.succeed("other" as const)
        : Effect.fail(err),
    ),
  );

/**
 * Makes an open store ready. Several processes may do this at the same moment,
 * and any of them may be killed: a new store gets its tables in one transaction,
 * after a second look under the write lock. A current store takes no lock. Returns what
 * was found.
 */
const prepareStore = (
  expectedVersion: number,
  trace: (step: string) => Effect.Effect<void>,
) =>
  Effect.gen(function* () {
    yield* trace("fk-pragma");
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe("PRAGMA foreign_keys = ON");
    const found = yield* lookAtStore(expectedVersion);
    if (found === "new" || found === "current") {
      // Switching to WAL does not invoke SQLite's busy handler, so wait here.
      yield* sql.unsafe("PRAGMA journal_mode = WAL").pipe(
        Effect.retry({
          while: isSqliteBusyError,
          schedule: Schedule.spaced("10 millis").pipe(
            Schedule.upTo({ duration: "2 seconds" }),
          ),
        }),
      );
    }
    yield* trace("create-store");
    if (found !== "new") return found;
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const now = yield* lookAtStore(expectedVersion);
          if (now === "new") yield* migrate;
          return now;
        }),
      )
      .pipe(
        Effect.provideService(SqlClient.BeginTransaction, "BEGIN IMMEDIATE"),
      );
  }).pipe(
    // RFC-0003 §3: a store that stays busy is db_busy, not an uncoded SqlError.
    Effect.catch((err) =>
      Effect.fail(isSqliteBusyError(err) ? new DbBusy() : err),
    ),
  );

/** The full startup order of RFC-0003 §6. */
export const StoreLiveWith = (opts: StoreLiveOptions = {}) => {
  const trace = opts.trace ?? (() => Effect.void);
  const expectedVersion = opts.expectedVersion ?? CURRENT;
  const loadSqlite = opts.loadSqlite ?? defaultLoadSqlite;

  return Layer.unwrap(
    Effect.gen(function* () {
      yield* trace("resolve-dir");
      const home = storeHome();
      yield* Effect.sync(() => mkdirSync(home, { recursive: true }));
      const file = join(home, "kb.sqlite");

      yield* trace("load-sqlite");
      const loaded = yield* loadSqlite();

      yield* trace("sqlite-version-check");
      yield* checkSqliteVersion(loaded.version);

      const openLayer = Layer.unwrap(
        Effect.gen(function* () {
          yield* trace("open-client");
          // WAL is enabled by prepareStore, so that a corrupt file does not fail
          // layer construction before a request can report
          // db_corrupt. The busy timeout is the 2 s of RFC-0003 §3.
          return SqliteClient.layer({
            filename: file,
            disableWAL: true,
            busyTimeout: Duration.seconds(2),
          });
        }),
      );

      const readyLayer = Layer.effect(
        ForeignFile,
        Effect.map(prepareStore(expectedVersion, trace), (found) =>
          found === "foreign" ? file : null,
        ),
      ).pipe(Layer.provideMerge(openLayer));

      const versionLayer = Layer.effectDiscard(
        Effect.gen(function* () {
          yield* trace("version-check");
          // The startup check reports nothing itself: a wrong version or a
          // corrupt file must be reported by each request (with its code),
          // not as a failed layer build.
          yield* checkSchemaVersionWith(expectedVersion).pipe(Effect.ignore);
        }),
      ).pipe(Layer.provideMerge(readyLayer));

      const storeLayer = Layer.succeed(Store, { home, file });
      return storeLayer.pipe(Layer.provideMerge(versionLayer));
    }),
  );
};

export const StoreLive = StoreLiveWith({});
