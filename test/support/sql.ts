import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";

// biome-ignore lint/suspicious/noExplicitAny: row shapes are test-defined
type Row = Record<string, any>;
type Param = string | number | null;

/** Raw SQL on the test's own connection, for inserts the services cannot make and for reads. */
export const rawSql = <T extends object = Row>(
  sqlText: string,
  params: Param[] = [],
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    return (yield* sql.unsafe<T>(sqlText, params)) as readonly T[];
  });

export const TABLES = [
  "boards",
  "board_id_counters",
  "columns",
  "reltypes",
  "tickets",
  "ticket_bodies",
  "tags",
  "links",
  "claims",
  "claim_log",
] as const;

/** Every row of the named tables (default: all that exist), ordered by rowid, as plain data. */
export const snapshot = (tables?: readonly string[]) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const existing = (yield* sql.unsafe<{ name: string }>(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name != 'effect_sql_migrations'",
    )).map((r) => r.name);
    const names = (tables ?? TABLES).filter((t) => existing.includes(t));
    const out: Record<string, Row[]> = {};
    for (const t of names)
      out[t] = [
        ...(yield* sql.unsafe<Row>(`select * from ${t} order by rowid`)),
      ];
    return out;
  });

/** Checkpoints the WAL, then returns the SHA-256 of the database file plus `snapshot()`. */
export const dbSnapshot = () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe("PRAGMA wal_checkpoint(TRUNCATE)");
    const file = (yield* sql.unsafe<{ file: string }>(
      "PRAGMA database_list",
    ))[0]?.file;
    const sha256 = createHash("sha256")
      .update(readFileSync(file ?? ""))
      .digest("hex");
    return { sha256, rows: yield* snapshot() };
  });

/** `EXPLAIN QUERY PLAN` detail strings. */
export const explainPlan = (sqlText: string, params: Param[] = []) =>
  Effect.gen(function* () {
    const rows = yield* rawSql<{ detail: string }>(
      `EXPLAIN QUERY PLAN ${sqlText}`,
      params,
    );
    return rows.map((r) => r.detail);
  });

/** Removes `--` line comments and `/* *\/` blocks (reylo adds a source comment to every query). */
export const stripSqlComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");

/**
 * Plain positional SQL and parameter list of a generated reylo query (its `sql` uses
 * `:name::type` markers), ready for `explainPlan`. Comments are stripped.
 */
export const queryText = (
  q: { sql: string },
  params: Record<string, Param>,
): { sql: string; params: Param[] } => {
  const order: Param[] = [];
  const sql = stripSqlComments(q.sql).replace(
    /:(\w+)::(?:nullable\((\w+)\)|(\w+))/g,
    (_m, name: string, a?: string, b?: string) => {
      order.push(params[name] ?? null);
      return `CAST(? AS ${(a ?? b ?? "text").toUpperCase()})`;
    },
  );
  return { sql, params: order };
};

/**
 * Wraps the SQL client in the environment so that every statement text is recorded.
 * Use: `const rec = recordStatements(); ... Effect.provide(rec.layer)` over a layer that has SqlClient,
 * then read `rec.statements`.
 */
export const recordStatements = () => {
  const statements: string[] = [];
  const wrap = (client: SqlClient.SqlClient): SqlClient.SqlClient =>
    new Proxy(client as unknown as (...a: unknown[]) => unknown, {
      apply: (target, thisArg, args) => {
        const first = args[0];
        statements.push(Array.isArray(first) ? first.join("?") : String(first));
        return Reflect.apply(target, thisArg, args);
      },
      get: (target, prop, receiver) => {
        const v = Reflect.get(target, prop, receiver);
        if (prop === "unsafe" && typeof v === "function")
          return (text: string, ...rest: unknown[]) => {
            statements.push(text);
            return (v as (...a: unknown[]) => unknown)(text, ...rest);
          };
        return v;
      },
    }) as unknown as SqlClient.SqlClient;
  const layer = Layer.effect(
    SqlClient.SqlClient,
    Effect.map(SqlClient.SqlClient, wrap),
  );
  return {
    statements,
    layer,
    reset: () => {
      statements.length = 0;
    },
  };
};
