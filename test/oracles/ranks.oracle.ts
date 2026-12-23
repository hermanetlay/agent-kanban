/**
 * This oracle owns the promise that ranks stay short at an open end: a column
 * that starts a run empty keeps ranks within six characters, and a column that
 * already holds ranks stays within six characters more than its longest rank
 * when the run began. It owns `src/core/ranks.ts#rankBetween`.
 *
 * ```ts
 * create({ title }) // → at the top of its column, a rank of at most 6 characters when the column was empty
 * move({ id }) // → at the bottom of its column, a rank of at most 6 more characters than the column's longest rank when the run began
 * removeColumn({ column, move_to }) // → active tickets at the bottom of the target column, within the same bound
 * ```
 *
 * A new ticket goes to the top of its column and a move with neither `before`
 * nor `after` goes to the bottom. The order stays right when an open end halves
 * the remaining space, but every fifth create at the top, or every sixth move
 * to the bottom, adds a character: after 1,000 creates the newest rank is 200
 * characters. There is no neighbour on the open side, so nothing about the
 * order calls for a longer rank there.
 *
 * A run at one end is a consecutive group of actions that produce a rank at
 * that end of one column: creates at the top, or moves to the bottom, including
 * the moves `removeColumn` makes into `move_to`. An action on another column
 * leaves the run alone; any other action on the column ends it. The run's bound
 * is fixed when it starts: 6 if the column holds no active ticket, otherwise 6
 * plus the length of its longest active rank then. A column seeded with an
 * old-code rank such as `00001`, many `0`s then `1`, or many `z`s then `i`
 * keeps those leading digits, so its bound includes their length.
 *
 * Short ranks: for every column, any run of up to 100,000 creates at the top or
 * moves to the bottom gives ranks of at most 6 characters when the column
 * started empty, and at most 6 characters more than the longest rank it held
 * when the run began otherwise. Authority: Decision by Hermanet Lay (GitHub
 * hermanetlay), 2026-12-23: count with 6 digits at an open end and keep the
 * digits already used up; RFC-0002 §4, where rank growth is expected only from
 * many moves into the same gap. When a column starts empty, its first rank is
 * still one short word; a run over old-code ranks may leave them long, because
 * ranks are not rewritten.
 *
 * The model does not compute a rank. From the plan it groups each column's
 * actions into runs, reads only the premise the driver records when a run
 * begins (the longest active rank length in that column), and predicts the
 * largest length every rank the run produces may have. It never reads the rank
 * production chose for the action. The driver runs the real services on a fresh
 * in-memory SQLite store, seeds old-code ranks with direct SQL, mixes runs at
 * both ends with inserts between two tickets, archives and a column removal
 * with `move_to`, and observes each produced rank at the checkpoint named for
 * its action. The check compares each observed rank's length with the run's
 * bound, and rejects a rank that was not observed. Generated histories repeat
 * each action up to 45 times, because a run shorter than about 30 actions stays
 * within the bound even when every step halves the space.
 *
 * Limits: repeated inserts between the same two tickets still lengthen ranks
 * (pinned by TC-RNK-005). Ticket placement, only the moved ticket changing,
 * paging and archived order are potential laws that are not checked here. The
 * histories reach runs of a few hundred actions; the 100,000-step claim is
 * checked directly on `rankBetween` in `test/unit/ranks.test.ts`. Ranks are never
 * rewritten or migrated, so a column with old long ranks stays long.
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import fc from "fast-check";
import { Boards, BoardsLive } from "../../src/core/boards.ts";
import { DbLive } from "../../src/core/db.ts";
import { FaultsNoop } from "../../src/core/faults.ts";
import { LinksLive } from "../../src/core/links.ts";
import { migrate } from "../../src/core/migrations.ts";
import {
  Query,
  type QueryListResult,
  QueryLive,
  type TicketSummary,
} from "../../src/core/query.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { Tickets, TicketsLive } from "../../src/core/tickets.ts";

process.env.XDG_CONFIG_HOME = "/nonexistent/kb-oracle";

// ---------------------------------------------------------------------------
// The world: the real services on an in-memory store
// ---------------------------------------------------------------------------

const T0 = "2026-12-18T10:00:00Z";
const BOARD = "OB1";
const COLUMNS = ["todo", "review"] as const;

type Column = 0 | 1;

const at = (time: string) => TestClock.setTime(Date.parse(time));

// biome-ignore lint/suspicious/noExplicitAny: service requirements are provided by `world`
type Run<A> = Effect.Effect<A, any, any>;

const world = <A>(body: Run<A>): Promise<A> => {
  const store = Layer.effectDiscard(migrate).pipe(
    Layer.provideMerge(SqliteLive(":memory:")),
  );
  const layer = Layer.mergeAll(
    BoardsLive,
    TicketsLive,
    QueryLive,
    LinksLive,
    DbLive,
    FaultsNoop,
    TestClock.layer(),
  ).pipe(Layer.provideMerge(store));
  const program = Effect.gen(function* () {
    yield* at(T0);
    yield* (yield* Boards).create({ name: "Oracle Board" });
    return yield* body;
  });
  return Effect.runPromise(
    Effect.scoped(Effect.provide(program, layer)) as Effect.Effect<A>,
  );
};

type Trace = ReadonlyArray<{ checkpoint: string; value: unknown }>;

const seen = (trace: Trace, checkpoint: string) =>
  trace.find((o) => o.checkpoint === checkpoint)?.value;

const drive = (
  observe: (checkpoint: string, value: unknown) => void,
  body: Run<void>,
): Promise<void> =>
  world(body).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// Histories and their plan
// ---------------------------------------------------------------------------

const ZEROS_LONG = `${"0".repeat(40)}1`;
const ZS_LONG = `${"z".repeat(40)}i`;

const SEEDS = {
  empty: { 0: [], 1: ["i"] },
  "00001": { 0: ["00001"], 1: ["i"] },
  "long zeros": { 0: [ZEROS_LONG], 1: ["i"] },
  "long zs": { 0: [ZS_LONG], 1: ["i"] },
  "long both": { 0: [ZEROS_LONG, ZS_LONG], 1: ["i"] },
} as const satisfies Record<string, Record<Column, readonly string[]>>;

type SeedKind = keyof typeof SEEDS;

const SEED_KINDS = [
  "empty",
  "00001",
  "long zeros",
  "long zs",
  "long both",
] as const satisfies readonly SeedKind[];

type OpKind = "top" | "bottom" | "between" | "archive" | "merge";

interface HistoryOp {
  readonly kind: OpKind;
  readonly column: Column;
  /** How many times in a row the action happens. */
  readonly times: number;
}

interface History {
  readonly seed: SeedKind;
  readonly ops: readonly HistoryOp[];
}

interface PlanSeed {
  readonly handle: number;
  readonly column: Column;
  readonly rank: string;
}

type PlanAction =
  | { readonly kind: "top"; readonly column: Column; readonly handle: number }
  | {
      readonly kind: "bottom";
      readonly column: Column;
      readonly ticket: number;
    }
  | {
      readonly kind: "between";
      readonly column: Column;
      readonly handle: number;
    }
  | {
      readonly kind: "archive";
      readonly column: Column;
      readonly ticket: number;
    }
  | { readonly kind: "merge"; readonly from: Column; readonly to: Column };

interface Plan {
  readonly seeds: readonly PlanSeed[];
  readonly actions: readonly PlanAction[];
}

/**
 * Resolves a history into concrete actions. A history may name an action that
 * is not legal at that point (an archive in an empty column, a second removal
 * of the same column, or an insert between fewer than two tickets); the plan
 * leaves that action out, so every plan is legal.
 */
const resolve = (h: History): Plan => {
  const seedSpec = SEEDS[h.seed];
  const seeds: PlanSeed[] = [];
  const active = new Map<number, Column>();
  let next = 0;
  for (const column of [0, 1] as const) {
    for (const rank of seedSpec[column]) {
      seeds.push({ handle: next, column, rank });
      active.set(next, column);
      next++;
    }
  }
  const removed = new Set<Column>();
  const actions: PlanAction[] = [];
  const ops = h.ops.flatMap((op) => Array.from({ length: op.times }, () => op));
  for (const op of ops) {
    if (op.kind === "merge") {
      if (removed.has(1) || removed.has(0)) continue;
      actions.push({ kind: "merge", from: 1, to: 0 });
      for (const [handle, column] of active)
        if (column === 1) active.set(handle, 0);
      removed.add(1);
      continue;
    }
    const column = op.column;
    if (removed.has(column)) continue;
    if (op.kind === "top") {
      const handle = next++;
      active.set(handle, column);
      actions.push({ kind: "top", column, handle });
    } else if (op.kind === "bottom") {
      let chosen: number | undefined;
      for (const [handle, at] of active)
        if (at === column) {
          chosen = handle;
          break;
        }
      if (chosen === undefined)
        for (const handle of active.keys()) {
          chosen = handle;
          break;
        }
      if (chosen === undefined) continue;
      active.set(chosen, column);
      actions.push({ kind: "bottom", column, ticket: chosen });
    } else if (op.kind === "between") {
      let count = 0;
      for (const at of active.values()) if (at === column) count++;
      if (count < 2) continue;
      const handle = next++;
      active.set(handle, column);
      actions.push({ kind: "between", column, handle });
    } else {
      let chosen: number | undefined;
      for (const [handle, at] of active)
        if (at === column) {
          chosen = handle;
          break;
        }
      if (chosen === undefined) continue;
      active.delete(chosen);
      actions.push({ kind: "archive", column, ticket: chosen });
    }
  }
  return { seeds, actions };
};

// ---------------------------------------------------------------------------
// The runs and the law's bound
// ---------------------------------------------------------------------------

const endOf = (
  action: PlanAction,
): { readonly kind: "top" | "bottom"; readonly column: Column } | null => {
  if (action.kind === "top") return { kind: "top", column: action.column };
  if (action.kind === "bottom")
    return { kind: "bottom", column: action.column };
  if (action.kind === "merge") return { kind: "bottom", column: action.to };
  return null;
};

const affects = (action: PlanAction, column: Column): boolean =>
  action.kind === "merge"
    ? action.to === column || action.from === column
    : action.column === column;

/** For each action, the index of the first action of its run, or -1. */
const runStarts = (actions: readonly PlanAction[]): number[] => {
  const last = new Map<Column, number>();
  const starts: number[] = [];
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i] as PlanAction;
    const end = endOf(action);
    if (end === null) starts.push(-1);
    else {
      const previous = last.get(end.column);
      if (previous === undefined) starts.push(i);
      else {
        const previousEnd = endOf(actions[previous] as PlanAction);
        starts.push(
          previousEnd !== null && previousEnd.kind === end.kind
            ? (starts[previous] as number)
            : i,
        );
      }
    }
    if (action.kind === "merge") {
      last.set(action.to, i);
      last.set(action.from, i);
    } else last.set(action.column, i);
  }
  return starts;
};

interface ExpectedRun {
  readonly checkpoint: string;
  /** Null when the driver recorded no premise for the run. */
  readonly bound: number | null;
}

interface Expected {
  readonly checks: readonly ExpectedRun[];
}

/**
 * The law's bound for every end action: 6 when the column was empty at the
 * run's start, otherwise the longest active rank length there plus 6. The
 * premise is the input the driver records at that start, never a rank the
 * action produced.
 */
const model = (plan: Plan, trace: Trace): Expected => {
  const starts = runStarts(plan.actions);
  const checks: ExpectedRun[] = [];
  for (let i = 0; i < plan.actions.length; i++) {
    const action = plan.actions[i] as PlanAction;
    if (endOf(action) === null) continue;
    const start = starts[i] as number;
    const premise = seen(trace, `premise-${start}`);
    const bound =
      premise === null ? 6 : typeof premise === "number" ? premise + 6 : null;
    checks.push({ checkpoint: `result-${i}`, bound });
  }
  return { checks };
};

// ---------------------------------------------------------------------------
// Histories: generated, constructed and fixed
// ---------------------------------------------------------------------------

/** Long enough for a run whose ranks grow to pass the bound at either end. */
const MAX_TIMES = 45;

const opArb: fc.Arbitrary<HistoryOp> = fc.record<HistoryOp>({
  kind: fc.constantFrom<OpKind[]>(
    "top",
    "bottom",
    "between",
    "archive",
    "merge",
  ),
  column: fc.constantFrom<Column[]>(0, 1),
  times: fc.integer({ min: 1, max: MAX_TIMES }),
});

const historyArb: fc.Arbitrary<History> = fc.record<History>({
  seed: fc.constantFrom<SeedKind[]>(...SEED_KINDS),
  ops: fc.array(opArb, { maxLength: 6 }),
});

const repeat = (
  times: number,
  kind: OpKind,
  column: Column = 0,
): HistoryOp[] => [{ kind, column, times }];

const MIXED_OPS: readonly HistoryOp[] = [
  ...repeat(3, "top"),
  ...repeat(1, "between"),
  ...repeat(5, "top"),
  ...repeat(1, "archive"),
  ...repeat(2, "bottom"),
  ...repeat(1, "merge"),
];

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const noCrash = (trace: Trace) =>
  differs("crash", "short ranks", seen(trace, "crash"), undefined);

const STATES = [
  "top run on an empty column",
  "bottom run on an empty column",
  "top run over an existing rank",
  "bottom run over an existing rank",
  "top run over a long rank",
  "bottom run over a long rank",
  "run after an insert between two tickets",
  "run after an archive",
  "column removed with move_to",
] as const;

oracleProperty({
  id: "ranks-short-ranks",
  owns: ["src/core/ranks.ts#rankBetween"],
  law: {
    statement:
      "For every column, any run of up to 100,000 creates at the top or moves to the bottom gives ranks of at most 6 characters when the column started empty, and at most 6 characters more than the longest rank it held when the run began otherwise.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23: count with 6 digits at an open end and keep the digits already used up; RFC-0002 §4.",
    limits:
      "Repeated inserts between the same two tickets still lengthen ranks (TC-RNK-005). Ticket placement, only the moved ticket changing, paging and archived order are other potential laws and are not checked. Histories cover a few hundred actions; the 100,000-step bound is checked directly on rankBetween in test/unit/ranks.test.ts. Ranks are not rewritten, so old long ranks stay long.",
  },
  histories: {
    arbitrary: historyArb,
    runs: 25,
    fixedSeeds: [23],
    states: [...STATES],
    constructed: [
      {
        name: "32 creates at the top of an empty column",
        enters: ["top run on an empty column"],
        build: (): History => ({ seed: "empty", ops: repeat(32, "top") }),
      },
      {
        name: "38 moves to the bottom of an empty column",
        enters: ["bottom run on an empty column"],
        build: (): History => ({ seed: "empty", ops: repeat(38, "bottom") }),
      },
      {
        name: "35 creates at the top over a long leading-zero rank",
        enters: ["top run over an existing rank", "top run over a long rank"],
        build: (): History => ({ seed: "long zeros", ops: repeat(35, "top") }),
      },
      {
        name: "45 moves to the bottom over a long leading-z rank",
        enters: [
          "bottom run over an existing rank",
          "bottom run over a long rank",
        ],
        build: (): History => ({ seed: "long zs", ops: repeat(45, "bottom") }),
      },
      {
        name: "32 creates at the top over an old-code 00001 rank",
        enters: ["top run over an existing rank"],
        build: (): History => ({ seed: "00001", ops: repeat(32, "top") }),
      },
      {
        name: "runs mixed with an insert, an archive and a column removal",
        enters: [
          "top run on an empty column",
          "top run over an existing rank",
          "bottom run over an existing rank",
          "run after an insert between two tickets",
          "run after an archive",
          "column removed with move_to",
        ],
        build: (): History => ({ seed: "empty", ops: [...MIXED_OPS] }),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "a few creates at the top",
        history: { seed: "empty", ops: repeat(3, "top") },
      },
      {
        name: "a column with both long ranks",
        history: {
          seed: "long both",
          ops: [...repeat(1, "top"), ...repeat(1, "bottom")],
        },
      },
    ],
  },
  resolve,
  model,
  reached: (plan, trace) => {
    const out = new Set<string>();
    const starts = runStarts(plan.actions);
    let hasMerge = false;
    for (let i = 0; i < plan.actions.length; i++) {
      const action = plan.actions[i] as PlanAction;
      if (action.kind === "merge") hasMerge = true;
      const end = endOf(action);
      if (end === null || starts[i] !== i) continue;
      const premise = seen(trace, `premise-${i}`);
      if (premise === null) {
        out.add(
          end.kind === "top"
            ? "top run on an empty column"
            : "bottom run on an empty column",
        );
      } else if (typeof premise === "number") {
        out.add(
          end.kind === "top"
            ? "top run over an existing rank"
            : "bottom run over an existing rank",
        );
        if (premise > 6)
          out.add(
            end.kind === "top"
              ? "top run over a long rank"
              : "bottom run over a long rank",
          );
      }
      let previous = i - 1;
      while (
        previous >= 0 &&
        !affects(plan.actions[previous] as PlanAction, end.column)
      )
        previous--;
      if (previous >= 0) {
        const before = plan.actions[previous] as PlanAction;
        if (before.kind === "between")
          out.add("run after an insert between two tickets");
        if (before.kind === "archive") out.add("run after an archive");
      }
    }
    if (hasMerge) out.add("column removed with move_to");
    return [...out];
  },
  driver: (plan, observe) => {
    const listColumn = (column: Column) =>
      Effect.gen(function* () {
        const query = yield* Query;
        const all: TicketSummary[] = [];
        let cursor: string | undefined;
        do {
          const page: QueryListResult = yield* query.list({
            board: BOARD,
            column: COLUMNS[column],
            limit: 200,
            ...(cursor === undefined ? {} : { cursor }),
          });
          all.push(...page.tickets);
          cursor = page.next_cursor;
        } while (cursor !== undefined);
        return all;
      });
    const longestIn = (column: Column) =>
      Effect.gen(function* () {
        const tickets = yield* listColumn(column);
        if (tickets.length === 0) return null as number | null;
        return Math.max(...tickets.map((t) => t.rank.length));
      });
    return drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const sql = yield* SqlClient.SqlClient;
        const ids: string[] = [];
        for (const seed of plan.seeds) {
          const ticket = yield* tickets.create({
            title: `Seed ${seed.handle}`,
            column: COLUMNS[seed.column],
          });
          ids[seed.handle] = ticket.id;
          yield* sql.unsafe("update tickets set rank = ? where id = ?", [
            seed.rank,
            ticket.id,
          ]);
        }
        const starts = runStarts(plan.actions);
        for (let i = 0; i < plan.actions.length; i++) {
          const action = plan.actions[i] as PlanAction;
          const end = endOf(action);
          if (end !== null && starts[i] === i)
            observe(`premise-${i}`, yield* longestIn(end.column));
          if (action.kind === "top") {
            const ticket = yield* tickets.create({
              title: `Top ${i}`,
              column: COLUMNS[action.column],
            });
            ids[action.handle] = ticket.id;
            observe(`result-${i}`, ticket.rank);
          } else if (action.kind === "bottom") {
            const ticket = yield* tickets.move({
              id: ids[action.ticket] as string,
              column: COLUMNS[action.column],
            });
            observe(`result-${i}`, ticket.rank);
          } else if (action.kind === "between") {
            const column = yield* listColumn(action.column);
            const neighbour = column[1];
            if (neighbour !== undefined) {
              const ticket = yield* tickets.create({
                title: `Between ${i}`,
                column: COLUMNS[action.column],
                before: neighbour.id,
              });
              ids[action.handle] = ticket.id;
            }
          } else if (action.kind === "archive") {
            yield* tickets.archive({ id: ids[action.ticket] as string });
          } else {
            const source = yield* listColumn(action.from);
            yield* boards.removeColumn({
              board: BOARD,
              column: COLUMNS[action.from],
              move_to: COLUMNS[action.to],
            });
            const after = new Map(
              (yield* listColumn(action.to)).map((t) => [t.id, t.rank]),
            );
            observe(
              `result-${i}`,
              source.map((t) => after.get(t.id) ?? null),
            );
          }
        }
      }),
    );
  },
  check: (_plan, trace, expected) => {
    const crash = noCrash(trace);
    if (crash) return crash;
    for (const run of expected.checks) {
      const value = seen(trace, run.checkpoint);
      if (value === undefined || run.bound === null)
        return violation(
          run.checkpoint,
          "the run's rank or its starting length was not observed",
          "short ranks",
          { actual: value, expected: "an observed rank" },
        );
      const ranks = Array.isArray(value) ? value : [value];
      for (const rank of ranks) {
        if (typeof rank !== "string")
          return violation(
            run.checkpoint,
            "a rank is not text",
            "short ranks",
            { actual: rank, expected: `at most ${run.bound} characters` },
          );
        if (rank.length > run.bound)
          return violation(
            run.checkpoint,
            `rank length ${rank.length} exceeds ${run.bound}`,
            "short ranks",
            { actual: rank, expected: `at most ${run.bound} characters` },
          );
      }
    }
    return pass;
  },
  calibrations: [
    {
      name: "a created rank grows past the bound",
      law: "short ranks",
      history: { fixed: "a few creates at the top" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint.startsWith("result-")
            ? { ...o, value: "a".repeat(7) }
            : o,
        ),
    },
  ],
});
