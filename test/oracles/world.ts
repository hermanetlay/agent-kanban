/** What several oracles share. It holds no laws. */
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { Boards, BoardsLive } from "../../src/core/boards.ts";
import { ClaimsLive } from "../../src/core/claims.ts";
import { DbLive } from "../../src/core/db.ts";
import { FaultsNoop } from "../../src/core/faults.ts";
import { LinksLive } from "../../src/core/links.ts";
import { migrate } from "../../src/core/migrations.ts";
import { QueryLive } from "../../src/core/query.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { TagsLive } from "../../src/core/tags.ts";
import { TicketsLive } from "../../src/core/tickets.ts";

process.env.XDG_CONFIG_HOME = "/nonexistent/kb-oracle";

/** The IDs of the two boards of `world`. */
export const BOARDS = ["OB1", "AB1"] as const;

// biome-ignore lint/suspicious/noExplicitAny: service requirements are provided by `world`
export type Run<A> = Effect.Effect<A, any, any>;

/** Runs `body` with the real services on an empty in-memory store. */
export const emptyWorld = (body: Run<void>): Promise<void> => {
  const store = Layer.effectDiscard(migrate).pipe(
    Layer.provideMerge(SqliteLive(":memory:")),
  );
  const layer = Layer.mergeAll(
    BoardsLive,
    TicketsLive,
    ClaimsLive,
    LinksLive,
    QueryLive,
    TagsLive,
    DbLive,
    FaultsNoop,
    TestClock.layer(),
  ).pipe(Layer.provideMerge(store));
  const program = Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-18T10:00:00Z"));
    yield* body;
  });
  return Effect.runPromise(
    Effect.scoped(Effect.provide(program, layer)) as Effect.Effect<void>,
  );
};

/** Runs `body` on a store with the two boards of `BOARDS`. */
export const world = (body: Run<void>): Promise<void> =>
  emptyWorld(
    Effect.gen(function* () {
      const boards = yield* Boards;
      yield* boards.create({ name: "Oracle Board" });
      yield* boards.create({ name: "Another Board" });
      yield* body;
    }),
  );

export type Trace = ReadonlyArray<{ checkpoint: string; value: unknown }>;

export const seen = (trace: Trace, checkpoint: string) =>
  trace.find((o) => o.checkpoint === checkpoint)?.value;

export const pick = <T>(from: readonly T[], n: number): T =>
  from[n % from.length] as T;

export interface Refusal {
  readonly code?: string;
  readonly _tag: string;
}

/** The error code of a refused call, or `ok`. */
export const outcome = (call: Run<unknown>): Run<string> =>
  Effect.match(call, {
    onSuccess: () => "ok",
    onFailure: (e: Refusal) => e.code ?? e._tag,
  });

/** Every row of every table, to see that a refused call changed nothing. */
export const everything: Run<string> = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql.unsafe<{ name: string }>(
    "select name from sqlite_master where type = 'table' order by name",
  );
  const rows: unknown[] = [];
  for (const { name } of tables)
    rows.push([name, yield* sql.unsafe(`select * from "${name}"`)]);
  return JSON.stringify(rows);
});
