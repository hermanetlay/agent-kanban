import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Context, Duration, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { isSqliteCorruptError } from "./db.ts";
import { SqliteUnsupported } from "./errors.ts";
import { CURRENT, migrate } from "./migrations.ts";
import { checkSchemaVersionWith } from "./schema-version.ts";

/** The store handle: directory and sqlite file. */
export class Store extends Context.Service<
  Store,
  { readonly file: string; readonly home: string }
>()("kb/Store") {}

/** KB_HOME ?? $XDG_DATA_HOME/kb ?? ~/.local/share/kb (RFC-0002). */
export const storeHome = (): string =>
  process.env.KB_HOME ??
  join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "kb");

export interface StoreLiveOptions {
  readonly trace?: (step: string) => Effect.Effect<void>;
  readonly loadSqlite?: () => Effect.Effect<{ readonly version: string }>;
  readonly expectedVersion?: number;
}

const MIN_SQLITE = "3.37.0";

const rootDir = resolve(import.meta.dir, "../..");

const pinnedSqliteVersion = (): string | undefined => {
  try {
    const text = readFileSync(join(rootDir, "sqlite.version"), "utf8");
    return /^version=(.+)$/m.exec(text)?.[1]?.trim();
  } catch {
    return undefined;
  }
};

const pinnedVersion = pinnedSqliteVersion();

const defaultLibPath = (): string =>
  join(
    rootDir,
    ".dev/lib",
    process.platform === "darwin" ? "libsqlite3.dylib" : "libsqlite3.so",
  );

const compareVersions = (a: string, b: string): number => {
  const pa = a.split(".").map((x) => Number(x) || 0);
  const pb = b.split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const defaultLoadSqlite = (): Effect.Effect<
  { readonly version: string },
  SqliteUnsupported
> =>
  Effect.try({
    try: () => {
      if (process.platform === "darwin") {
        const lib = process.env.KB_SQLITE_LIB ?? defaultLibPath();
        Database.setCustomSQLite(lib);
      }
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
        required:
          process.platform === "darwin" && pinnedVersion
            ? pinnedVersion
            : MIN_SQLITE,
      }),
  });

const checkSqliteVersion = (version: string) =>
  Effect.gen(function* () {
    if (compareVersions(version, MIN_SQLITE) < 0) {
      return yield* new SqliteUnsupported({
        found: version,
        required: MIN_SQLITE,
      });
    }
    if (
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

      const isNew = !existsSync(file);

      const openLayer = Layer.unwrap(
        Effect.gen(function* () {
          yield* trace("open-client");
          // WAL is enabled below, inside the fk-pragma step, so that a corrupt
          // file does not fail layer construction before a request can report
          // db_corrupt. The busy timeout is the 2 s of RFC-0003 §3.
          return SqliteClient.layer({
            filename: file,
            disableWAL: true,
            busyTimeout: Duration.seconds(2),
          });
        }),
      );

      const fkLayer = Layer.effectDiscard(
        Effect.gen(function* () {
          yield* trace("fk-pragma");
          const sql = yield* SqlClient.SqlClient;
          yield* sql.unsafe("PRAGMA foreign_keys = ON");
          yield* sql
            .unsafe("PRAGMA journal_mode = WAL")
            .pipe(
              Effect.catch((err) =>
                isSqliteCorruptError(err) ? Effect.void : Effect.fail(err),
              ),
            );
        }),
      ).pipe(Layer.provideMerge(openLayer));

      const createLayer = Layer.effectDiscard(
        Effect.gen(function* () {
          yield* trace("create-store");
          if (isNew) yield* migrate;
        }),
      ).pipe(Layer.provideMerge(fkLayer));

      const versionLayer = Layer.effectDiscard(
        Effect.gen(function* () {
          yield* trace("version-check");
          // The startup check reports nothing itself: a wrong version or a
          // corrupt file must be reported by each request (with its code),
          // not as a failed layer build.
          yield* checkSchemaVersionWith(expectedVersion).pipe(Effect.ignore);
        }),
      ).pipe(Layer.provideMerge(createLayer));

      const storeLayer = Layer.succeed(Store, { home, file });
      return storeLayer.pipe(Layer.provideMerge(versionLayer));
    }),
  );
};

export const StoreLive = StoreLiveWith({});
