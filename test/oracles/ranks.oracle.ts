/**
 * This oracle owns four promises about ranks: a ticket is listed where the call
 * put it, its rank stays short when it goes to the top or the bottom of a
 * column, it is the shortest that fits between two others, and moving a ticket
 * leaves every other rank alone. It owns
 * `src/core/ranks.ts`, `rankBeforeOrAfter`, `createInTx`, `move` and `moveInTx`
 * in `src/core/tickets.ts`, and `removeColumn` in `src/core/boards.ts`.
 *
 * ```ts
 * create({ title, column }) // → at the top of the column, with a rank of at most 6 characters when the column was empty
 * move({ id }) // → at the bottom of its column, with a rank at most 6 characters longer than the longest there when the run began
 * move({ id, column, before: other }) // → directly above `other`
 * removeColumn({ column, move_to }) // → its tickets at the bottom of `move_to`, in their old order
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
 * Placement: for every sequence of creates, moves, archives and column changes,
 * each column lists its tickets in the order those calls imply. Authority:
 * Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23: a create goes to
 * the top and a move to the bottom, unless `before` or `after` names a
 * neighbour; an archived ticket leaves the list; a removed column's tickets go
 * to the bottom of `move_to` in their old order (PRD FR5b, FR8, FR9; RFC-0002
 * §4). Short ranks alone would accept the rank `i` for every ticket, which
 * lists them by ID instead of by place.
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
 * Shortest rank: for every ticket placed between two others, its rank is the
 * shortest that fits. Authority: Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-23; RFC-0002 §4. A rank that is longer than it has to be still lists
 * the ticket in the right place, so no other law would notice, while every later
 * ticket in that gap gets a longer rank too. The model counts instead of
 * choosing: with `n` characters there are 36^n places, and a length fits when one
 * of them lies between the two neighbours. The driver writes the two ranks into
 * the store, and puts a new or a moved ticket between them.
 *
 * Only the moved ticket changes: for every move, every other ticket keeps its
 * rank. Authority: PRD FR9 and RFC-0002 §4, approved as a law by Hermanet Lay
 * (GitHub hermanetlay), 2026-12-23. An agent that remembers a rank, or a list
 * that is being read, stays right when somebody else moves a ticket. The model
 * names the tickets that exist and did not move; the check compares their ranks
 * just before and just after the move, archived tickets included.
 *
 * No model computes a rank. For placement, the model keeps one plain list
 * of tickets per column, and the check compares it after every action with what
 * `list` returns. Histories narrow one gap 20 times, and start from ranks of
 * before the fix, because that is where two ranks come closest.
 *
 * For short ranks, the model groups each column's actions into runs, reads only the premise the driver records when a run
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
 * (pinned by TC-RNK-005). The
 * order of the columns, page boundaries and the order of archived tickets are
 * not checked. The short-ranks histories reach runs of a few hundred actions; the 100,000-step claim is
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
      "Repeated inserts between the same two tickets still lengthen ranks (TC-RNK-005). Histories cover a few hundred actions; the 100,000-step bound is checked directly on rankBetween in test/unit/ranks.test.ts. Ranks are not rewritten, so old long ranks stay long.",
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

// ---------------------------------------------------------------------------
// Placement: histories and their plan
// ---------------------------------------------------------------------------

type Near = "none" | "before" | "after";
type PlacementKind =
  | "create"
  | "move"
  | "archive"
  | "add column"
  | "rename column"
  | "reorder column"
  | "remove column";

/**
 * One choice in a history. The numbers pick from whatever exists at that
 * point (`pick % length`), so every combination resolves to legal calls.
 */
interface PlacementOp {
  readonly kind: PlacementKind;
  readonly ticket: number;
  readonly column: number;
  readonly near: Near;
  readonly neighbour: number;
  /** How many times in a row; a repeated create keeps the same neighbour. */
  readonly times: number;
  /** A create reads the ticket from a markdown file. */
  readonly file: boolean;
}

/** The ranks in the first column before the first action. */
const STARTS = {
  empty: [],
  "old ranks": ["00001", "0001", "9", "i", "zz", "zzzi"],
  "used-up digits": ["0000001", "zzzzzzi"],
} as const;

interface PlacementHistory {
  /** "old ranks" starts the first column with ranks from before the fix. */
  readonly start: keyof typeof STARTS;
  readonly ops: readonly PlacementOp[];
}

type Place = { readonly near: Near; readonly neighbour: number | null };

type PlacementAction =
  | ({
      readonly kind: "create";
      readonly file: boolean;
      readonly ticket: number;
      readonly column: string;
    } & Place)
  | ({
      readonly kind: "move";
      readonly ticket: number;
      readonly column: string;
      readonly from: string;
    } & Place)
  | { readonly kind: "archive"; readonly ticket: number }
  | { readonly kind: "add column"; readonly column: string }
  | {
      readonly kind: "rename column";
      readonly column: string;
      readonly name: string;
    }
  | {
      readonly kind: "reorder column";
      readonly column: string;
      readonly position: number;
    }
  | {
      readonly kind: "remove column";
      readonly column: string;
      readonly to: string;
      readonly holds: number;
    };

interface PlacementPlan {
  /** Ranks of tickets 0, 1, … in the first column, top to bottom. */
  readonly seeds: readonly string[];
  readonly actions: readonly PlacementAction[];
}

const START_COLUMNS = ["backlog", "todo", "review"] as const;

/**
 * Tracks which column each active ticket is in, which is all that legality
 * needs. Where a ticket stands in its column is left to the model.
 */
const resolvePlacement = (h: PlacementHistory): PlacementPlan => {
  const seeds: readonly string[] = STARTS[h.start];
  const columns: string[] = [...START_COLUMNS];
  const home = new Map<number, string>(
    seeds.map((_, ticket) => [ticket, START_COLUMNS[0]]),
  );
  const actions: PlacementAction[] = [];
  let nextTicket = seeds.length;
  let nextColumn = 1;
  const pick = <T>(from: readonly T[], n: number): T | undefined =>
    from[n % from.length];
  for (const op of h.ops) {
    const column = pick(columns, op.column) as string;
    const ticket = pick([...home.keys()], op.ticket);
    const others = [...home]
      .filter(
        ([id, where]) =>
          where === column && !(op.kind === "move" && id === ticket),
      )
      .map(([id]) => id);
    const neighbour =
      op.near === "none" ? null : (pick(others, op.neighbour) ?? null);
    const place: Place = {
      near: neighbour === null ? "none" : op.near,
      neighbour,
    };
    for (let i = 0; i < op.times; i++) {
      if (op.kind === "create") {
        home.set(nextTicket, column);
        actions.push({
          kind: "create",
          file: op.file,
          ticket: nextTicket,
          column,
          ...place,
        });
        nextTicket++;
      } else if (op.kind === "move") {
        if (ticket === undefined) break;
        const from = home.get(ticket) as string;
        home.set(ticket, column);
        actions.push({ kind: "move", ticket, column, from, ...place });
      } else {
        if (op.kind === "archive") {
          if (ticket === undefined) break;
          home.delete(ticket);
          actions.push({ kind: "archive", ticket });
        } else if (op.kind === "add column") {
          const added = `x${nextColumn++}`;
          columns.push(added);
          actions.push({ kind: "add column", column: added });
        } else if (op.kind === "rename column") {
          const name = `Name ${nextColumn++}`;
          actions.push({ kind: "rename column", column, name });
        } else if (op.kind === "reorder column") {
          const position = op.neighbour % columns.length;
          actions.push({ kind: "reorder column", column, position });
        } else {
          const to = pick(
            columns.filter((c) => c !== column),
            op.neighbour,
          );
          if (to === undefined) break;
          for (const [id, where] of home)
            if (where === column) home.set(id, to);
          columns.splice(columns.indexOf(column), 1);
          const holds = others.length;
          actions.push({ kind: "remove column", column, to, holds });
        }
        break; // Only creates and moves repeat.
      }
    }
  }
  return { seeds, actions };
};

// ---------------------------------------------------------------------------
// Placement: the model
// ---------------------------------------------------------------------------

/** The tickets of each column that holds any, top to bottom. */
type Board = Readonly<Record<string, readonly number[]>>;

/**
 * The board after one action, as plain lists: take the ticket out, then put it
 * where the call says. Ranks do not appear here.
 */
const place = (board: Board, action: PlacementAction): Board => {
  const next = new Map(Object.entries(board));
  const without = (ticket: number) => {
    for (const [column, tickets] of next)
      next.set(
        column,
        tickets.filter((t) => t !== ticket),
      );
  };
  if (action.kind === "archive") without(action.ticket);
  // RFC-0002 §4 (FR8, FR9): top on create, bottom on move, else at the neighbour.
  if (action.kind === "create" || action.kind === "move") {
    without(action.ticket);
    const list = [...(next.get(action.column) ?? [])];
    const index =
      action.neighbour === null
        ? action.kind === "create"
          ? 0
          : list.length
        : list.indexOf(action.neighbour) + (action.near === "after" ? 1 : 0);
    list.splice(index, 0, action.ticket);
    next.set(action.column, list);
  }
  // PRD FR5b: to the bottom of the target, in their old order.
  if (action.kind === "remove column") {
    next.set(action.to, [
      ...(next.get(action.to) ?? []),
      ...(next.get(action.column) ?? []),
    ]);
    next.delete(action.column);
  }
  // Adding, renaming or reordering a column leaves every ticket where it is.
  return Object.fromEntries([...next].filter(([, tickets]) => tickets.length));
};

/** The expected board at the start and after each action. */
const placementModel = (plan: PlacementPlan): Board[] => {
  let board: Board = plan.seeds.length
    ? { [START_COLUMNS[0]]: plan.seeds.map((_, ticket) => ticket) }
    : {};
  const boards = [board];
  for (const action of plan.actions) {
    board = place(board, action);
    boards.push(board);
  }
  return boards;
};

// ---------------------------------------------------------------------------
// Placement: the oracle
// ---------------------------------------------------------------------------

const placementOpArb: fc.Arbitrary<PlacementOp> = fc.record<PlacementOp>({
  kind: fc.constantFrom<PlacementKind[]>(
    // Repeated entries are weights: creates and moves are what ranks are for.
    "create",
    "create",
    "create",
    "move",
    "move",
    "move",
    "archive",
    "add column",
    "rename column",
    "reorder column",
    "remove column",
  ),
  ticket: fc.nat({ max: 40 }),
  column: fc.nat({ max: 3 }),
  near: fc.constantFrom<Near[]>("none", "before", "after"),
  neighbour: fc.nat({ max: 40 }),
  times: fc.oneof(
    { weight: 3, arbitrary: fc.constant(1) },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: 20 }) },
  ),
  file: fc.boolean(),
});

const placementArb: fc.Arbitrary<PlacementHistory> =
  fc.record<PlacementHistory>({
    start: fc.constantFrom<PlacementHistory["start"][]>(
      "empty",
      "old ranks",
      "used-up digits",
    ),
    ops: fc.array(placementOpArb, { maxLength: 12 }),
  });

const op = (
  kind: PlacementKind,
  choice: Partial<PlacementOp> = {},
): PlacementOp => ({
  kind,
  ticket: 0,
  column: 0,
  near: "none",
  neighbour: 0,
  times: 1,
  file: false,
  ...choice,
});

const PLACEMENT_STATES = [
  "used-up digits",
  "create before a ticket",
  "create after a ticket",
  "create from a file",
  "move before a ticket",
  "move after a ticket",
  "move to the bottom of its own column",
  "move to another column",
  "archive",
  "remove a column that holds tickets",
  "add, rename or reorder a column",
  "20 creates into one gap",
  "a new top and bottom over old ranks",
] as const;

const PLACEMENT_HISTORIES = [
  {
    name: "20 creates just above one ticket, then 20 just below another",
    enters: [
      "20 creates into one gap",
      "create before a ticket",
      "create after a ticket",
    ],
    build: (): PlacementHistory => ({
      start: "empty",
      ops: [
        op("create", { times: 2 }),
        op("create", { near: "before", neighbour: 0, times: 20 }),
        op("create", { near: "after", neighbour: 1, times: 20 }),
      ],
    }),
  },
  {
    name: "past ranks whose first digits are used up",
    enters: ["used-up digits"],
    build: (): PlacementHistory => ({
      start: "used-up digits",
      ops: [
        op("create", { times: 20 }),
        op("create", { times: 20 }),
        op("move", { times: 20 }),
        op("move", { times: 20 }),
        op("move", { ticket: 1 }),
      ],
    }),
  },
  {
    name: "files at the top, and above and below a ticket",
    enters: ["create from a file"],
    build: (): PlacementHistory => ({
      start: "old ranks",
      ops: [
        op("create", { file: true }),
        op("create", { file: true, near: "before", neighbour: 2 }),
        op("create", { file: true, near: "after", neighbour: 2, times: 3 }),
        op("create", { file: true, column: 1 }),
      ],
    }),
  },
  {
    name: "creates into every gap between old ranks",
    enters: ["create before a ticket", "create after a ticket"],
    build: (): PlacementHistory => ({
      start: "old ranks",
      ops: [0, 1, 2, 3, 4, 5].flatMap((neighbour) => [
        op("create", { near: "before", neighbour, times: 8 }),
        op("create", { near: "after", neighbour, times: 8 }),
      ]),
    }),
  },
  {
    name: "a new top and a new bottom over old ranks",
    enters: [
      "a new top and bottom over old ranks",
      "move to the bottom of its own column",
    ],
    build: (): PlacementHistory => ({
      start: "old ranks",
      ops: [
        op("create", { times: 3 }),
        op("move", { ticket: 2, times: 3 }),
        op("move", { ticket: 3 }),
      ],
    }),
  },
  // A rank that ended in 0 would leave no room just above it. These two
  // step to where one would appear, then insert twice into that spot.
  {
    name: "inserts above a ticket that stepped down past a round rank",
    enters: ["archive", "create after a ticket"],
    build: (): PlacementHistory => ({
      start: "empty",
      ops: [
        op("create", { times: 2 }),
        op("move", { ticket: 1 }),
        op("archive", { ticket: 0 }),
        op("create", { times: 2 }),
        op("create", { near: "after", neighbour: 2 }),
        op("create", { near: "after", neighbour: 3 }),
      ],
    }),
  },
  {
    name: "inserts below the top after 20 creates",
    enters: ["create after a ticket"],
    build: (): PlacementHistory => ({
      start: "empty",
      ops: [
        op("create", { times: 20 }),
        op("create", { near: "after", neighbour: 19 }),
        op("create", { near: "after", neighbour: 20 }),
      ],
    }),
  },
  {
    name: "moves next to a neighbour, within a column and across columns",
    enters: [
      "move before a ticket",
      "move after a ticket",
      "move to another column",
    ],
    build: (): PlacementHistory => ({
      start: "empty",
      ops: [
        op("create", { times: 4 }),
        op("create", { column: 1, times: 2 }),
        op("move", { ticket: 0, near: "before", neighbour: 2 }),
        op("move", { ticket: 3, near: "after", neighbour: 0 }),
        op("move", { ticket: 1, column: 1, near: "before", neighbour: 0 }),
        op("move", { ticket: 2, column: 1 }),
      ],
    }),
  },
  {
    name: "an archived neighbour, column changes and a removed column",
    enters: [
      "archive",
      "add, rename or reorder a column",
      "remove a column that holds tickets",
    ],
    build: (): PlacementHistory => ({
      start: "empty",
      ops: [
        op("create", { times: 4 }),
        op("create", { column: 1, times: 3 }),
        op("archive", { ticket: 2 }),
        op("create", { near: "after", neighbour: 2 }),
        op("add column"),
        op("rename column", { column: 1 }),
        op("reorder column", { neighbour: 2 }),
        op("remove column", { column: 0, neighbour: 1 }),
        op("create", { column: 1 }),
      ],
    }),
  },
];

const placementReached = (plan: PlacementPlan): string[] => {
  const out = new Set<(typeof PLACEMENT_STATES)[number]>();
  const into = new Map<string, number>();
  let top = false;
  let bottom = false;
  if (plan.seeds.some((rank) => /^(0{6}|z{6})/.test(rank)))
    out.add("used-up digits");
  for (const action of plan.actions) {
    if (action.kind === "archive") out.add("archive");
    else if (action.kind === "remove column") {
      if (action.holds > 0) out.add("remove a column that holds tickets");
    } else if (action.kind === "create" || action.kind === "move") {
      if (action.near !== "none")
        out.add(`${action.kind} ${action.near} a ticket`);
      if (action.kind === "move" && action.column !== action.from)
        out.add("move to another column");
      if (action.near === "none" && action.column === START_COLUMNS[0]) {
        if (action.kind === "create") top = true;
        else bottom = true;
      }
      if (
        action.kind === "move" &&
        action.near === "none" &&
        action.column === action.from
      )
        out.add("move to the bottom of its own column");
      if (action.kind === "create" && action.file)
        out.add("create from a file");
      if (action.kind === "create" && action.neighbour !== null) {
        const gap = `${action.near} ${action.neighbour}`;
        into.set(gap, (into.get(gap) ?? 0) + 1);
        if (into.get(gap) === 20) out.add("20 creates into one gap");
      }
    } else out.add("add, rename or reorder a column");
  }
  if (plan.seeds.length && top && bottom)
    out.add("a new top and bottom over old ranks");
  return [...out];
};

/** Makes the calls and looks at the whole board after each one. */
const placementDriver = (
  plan: PlacementPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  drive(
    observe,
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      const boards = yield* Boards;
      const query = yield* Query;
      const sql = yield* SqlClient.SqlClient;
      const ids: string[] = [];
      /** What a caller sees: each column's tickets in the order listed, and every rank. */
      const look = (step: number) =>
        Effect.gen(function* () {
          const board: Record<string, number[]> = {};
          const ranks: Record<number, string> = {};
          for (const archived of [false, true]) {
            let cursor: string | undefined;
            do {
              const page: QueryListResult = yield* query.list({
                limit: 200,
                archived,
                ...(cursor === undefined ? {} : { cursor }),
              });
              for (const t of page.tickets) {
                const ticket = ids.indexOf(t.id);
                ranks[ticket] = t.rank;
                if (archived) continue;
                board[t.column] ??= [];
                board[t.column]?.push(ticket);
              }
              cursor = page.next_cursor;
            } while (cursor !== undefined);
          }
          observe(`board-${step}`, board);
          observe(`ranks-${step}`, ranks);
        });
      for (const [ticket, rank] of plan.seeds.entries()) {
        const made = yield* tickets.create({
          title: `Seed ${ticket}`,
          column: START_COLUMNS[0],
        });
        ids[ticket] = made.id;
        yield* sql.unsafe("update tickets set rank = ? where id = ?", [
          rank,
          made.id,
        ]);
      }
      yield* look(0);
      for (const [i, action] of plan.actions.entries()) {
        if (action.kind === "create" || action.kind === "move") {
          const neighbour =
            action.neighbour === null
              ? {}
              : { [action.near]: ids[action.neighbour] as string };
          if (action.kind === "create" && action.file)
            ids[action.ticket] = (yield* tickets.createFromMarkdown({
              text: `---\ntitle: Ticket ${action.ticket}\ncolumn: ${action.column}\n---\n`,
              ...neighbour,
            })).ticket.id;
          else if (action.kind === "create")
            ids[action.ticket] = (yield* tickets.create({
              title: `Ticket ${action.ticket}`,
              column: action.column,
              ...neighbour,
            })).id;
          else
            yield* tickets.move({
              id: ids[action.ticket] as string,
              // Leaving the column out means the ticket's own column.
              ...(action.column === action.from
                ? {}
                : { column: action.column }),
              ...neighbour,
            });
        } else if (action.kind === "archive")
          yield* tickets.archive({ id: ids[action.ticket] as string });
        else if (action.kind === "add column")
          yield* boards.addColumn({ name: action.column });
        else if (action.kind === "rename column")
          yield* boards.renameColumn({
            column: action.column,
            name: action.name,
          });
        else if (action.kind === "reorder column")
          yield* boards.reorderColumn({
            column: action.column,
            position: action.position,
          });
        else
          yield* boards.removeColumn({
            column: action.column,
            move_to: action.to,
          });
        yield* look(i + 1);
      }
    }),
  );

oracleProperty({
  id: "ranks-placement",
  owns: [
    "src/core/ranks.ts",
    "src/core/tickets.ts#rankBeforeOrAfter",
    "src/core/tickets.ts#createInTx",
    "src/core/boards.ts#removeColumn",
  ],
  law: {
    statement:
      "For every sequence of creates, moves, archives and column changes, each column lists its tickets in the order those calls imply.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23: a create goes to the top and a move to the bottom, unless before or after names a neighbour; an archived ticket leaves the list; a removed column's tickets go to the bottom of move_to in their old order. PRD FR5b, FR8, FR9; RFC-0002 §4.",
    limits:
      "The order of the columns themselves, page boundaries, filters and the order of archived tickets are not checked. Every create names its column. Calls that are refused, such as an archived neighbour, are not generated.",
  },
  histories: {
    arbitrary: placementArb,
    runs: 40,
    fixedSeeds: [29],
    states: [...PLACEMENT_STATES],
    constructed: PLACEMENT_HISTORIES,
    bases: 1,
    fixed: [
      {
        name: "two creates",
        history: { start: "empty", ops: [op("create", { times: 2 })] },
      },
    ],
  },
  resolve: resolvePlacement,
  model: placementModel,
  reached: placementReached,
  driver: placementDriver,
  check: (_plan, trace, expected) => {
    const crash = differs(
      "crash",
      "placement",
      seen(trace, "crash"),
      undefined,
    );
    if (crash) return crash;
    for (const [i, board] of expected.entries()) {
      const wrong = differs(
        `board-${i}`,
        "placement",
        seen(trace, `board-${i}`),
        board,
      );
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the new ticket is listed below the old one",
      law: "placement",
      history: { fixed: "two creates" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "board-2" ? { ...o, value: { backlog: [0, 1] } } : o,
        ),
    },
    {
      name: "a ticket is missing from the list",
      law: "placement",
      history: { fixed: "two creates" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "board-2" ? { ...o, value: { backlog: [1] } } : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Only the moved ticket changes
// ---------------------------------------------------------------------------

type Ranks = Readonly<Record<string, string>>;

const MOVED_LAW = "only the moved ticket changes";

oracleProperty({
  id: "ranks-only-the-moved-ticket",
  owns: ["src/core/tickets.ts#move", "src/core/tickets.ts#moveInTx"],
  law: {
    statement: "For every move, every other ticket keeps its rank.",
    authority:
      "PRD FR9; RFC-0002 §4. Approved by Hermanet Lay (GitHub hermanetlay), 2026-12-23.",
    limits:
      "Moves that are refused are not generated. The other calls in a history only set the board up. One board.",
  },
  histories: {
    arbitrary: placementArb,
    runs: 40,
    fixedSeeds: [53],
    states: [...PLACEMENT_STATES],
    constructed: PLACEMENT_HISTORIES,
    bases: 1,
    fixed: [
      {
        name: "a move to the bottom",
        history: {
          start: "empty",
          ops: [op("create", { times: 3 }), op("move", { ticket: 2 })],
        },
      },
    ],
  },
  resolve: resolvePlacement,
  /** For each move, the tickets that exist by then and are not the one moved. */
  model: (plan) => {
    const all = plan.seeds.map((_, ticket) => ticket);
    return plan.actions.flatMap((action, step) => {
      if (action.kind === "create") all.push(action.ticket);
      return action.kind === "move"
        ? [{ step, others: all.filter((t) => t !== action.ticket) }]
        : [];
    });
  },
  reached: placementReached,
  driver: placementDriver,
  check: (_plan, trace, moves) => {
    const crash = differs("crash", MOVED_LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const { step, others } of moves) {
      const of = (at: number) => {
        const ranks = seen(trace, `ranks-${at}`) as Ranks;
        return others.map((ticket) => [ticket, ranks[ticket] ?? "missing"]);
      };
      const before = of(step);
      const lost = differs(
        `ranks-${step}`,
        MOVED_LAW,
        before.filter(([, rank]) => rank === "missing"),
        [],
      );
      if (lost) return lost;
      const changed = differs(
        `ranks-${step + 1}`,
        MOVED_LAW,
        of(step + 1),
        before,
      );
      if (changed) return changed;
    }
    return pass;
  },
  calibrations: [
    {
      name: "a neighbour gets a new rank",
      law: MOVED_LAW,
      history: { fixed: "a move to the bottom" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "ranks-4"
            ? { ...o, value: { ...(o.value as Ranks), 0: "changed" } }
            : o,
        ),
    },
    {
      name: "another ticket disappears",
      law: MOVED_LAW,
      history: { fixed: "a move to the bottom" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "ranks-4") return o;
          const { 0: _gone, ...rest } = o.value as Ranks;
          return { ...o, value: rest };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Shortest rank between two tickets
// ---------------------------------------------------------------------------

const SHORTEST_LAW = "shortest rank";
const RANK_DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

const WAYS = [
  "create before",
  "create after",
  "move before",
  "move after",
] as const;

interface GapHistory {
  /** Two different ranks, in any order. */
  readonly ranks: readonly [string, string];
  readonly way: (typeof WAYS)[number];
}

const gapOf = ({ ranks }: GapHistory): readonly [string, string] =>
  ranks[0] < ranks[1] ? ranks : [ranks[1], ranks[0]];

/** Where a rank lies when the line from 0 to 1 has 36^`digits` places. */
const placeOf = (rank: string, digits: number): bigint =>
  [...rank.padEnd(digits, "0")].reduce(
    (sum, digit) => sum * 36n + BigInt(RANK_DIGITS.indexOf(digit)),
    0n,
  );

/** The fewest characters that name a place between the two ranks. */
const fewestCharacters = ([low, high]: readonly [string, string]): number => {
  const digits = Math.max(low.length, high.length) + 1;
  for (let length = 1; length < digits; length++) {
    // A place of this length is every so many of the finest places.
    const apart = 36n ** BigInt(digits - length);
    const next = (placeOf(low, digits) / apart + 1n) * apart;
    if (next < placeOf(high, digits)) return length;
  }
  return digits;
};

/** Digits at the ends and in the middle, because that is where a gap is tight. */
const rankArb = fc
  .array(fc.constantFrom("0", "1", "2", "h", "i", "y", "z"), {
    minLength: 1,
    maxLength: 5,
  })
  .filter((digits) => digits.at(-1) !== "0");

const gapArb = fc
  .record({ low: rankArb, high: rankArb, way: fc.constantFrom(...WAYS) })
  .filter(({ low, high }) => low.join("") !== high.join(""));

type GapDraw = {
  readonly low: readonly string[];
  readonly high: readonly string[];
  readonly way: GapHistory["way"];
};

const drawn = (low: string, high: string, way: GapHistory["way"]): GapDraw => ({
  low: [...low],
  high: [...high],
  way,
});

oracleProperty({
  id: "ranks-shortest",
  owns: ["src/core/ranks.ts", "src/core/tickets.ts#rankBeforeOrAfter"],
  law: {
    statement:
      "For every ticket placed between two others, its rank is the shortest that fits.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. RFC-0002 §4.",
    limits:
      "Only the length is owed; which of the shortest ranks is used is free. The top and the bottom of a column are owned by ranks-short-ranks.",
  },
  histories: {
    arbitrary: gapArb as fc.Arbitrary<GapDraw>,
    runs: 60,
    fixedSeeds: [31],
    states: [
      ...WAYS,
      "room at once",
      "one step apart",
      "one rank inside another",
    ],
    constructed: [
      {
        name: "far apart",
        enters: ["room at once", "create before"],
        build: (): GapDraw => drawn("1", "z", "create before"),
      },
      {
        name: "one step apart",
        enters: ["one step apart", "create after"],
        build: (): GapDraw => drawn("h", "i", "create after"),
      },
      {
        name: "the lower rank starts the higher one",
        enters: ["one rank inside another", "move before"],
        build: (): GapDraw => drawn("h", "h01", "move before"),
      },
      {
        name: "one step apart, and the higher rank is longer",
        enters: ["one step apart", "move after"],
        build: (): GapDraw => drawn("hz", "i2", "move after"),
      },
      {
        name: "nothing left under the lower rank",
        enters: ["one step apart"],
        build: (): GapDraw => drawn("hzz", "i", "create before"),
      },
    ],
    bases: 1,
    fixed: [
      { name: "one step apart", history: drawn("h", "i", "create before") },
    ],
  },
  resolve: ({ low, high, way }): GapHistory => ({
    ranks: [low.join(""), high.join("")],
    way,
  }),
  model: (h) => fewestCharacters(gapOf(h)),
  reached: (h) => {
    const [low, high] = gapOf(h);
    const apart = placeOf(high.slice(0, 1), 1) - placeOf(low.slice(0, 1), 1);
    return [
      h.way,
      ...(apart > 1n ? ["room at once"] : []),
      ...(apart === 1n ? ["one step apart"] : []),
      ...(high.startsWith(low) ? ["one rank inside another"] : []),
    ];
  },
  driver: (h, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const sql = yield* SqlClient.SqlClient;
        const [low, high] = gapOf(h);
        const ids: string[] = [];
        for (const rank of [low, high]) {
          const { id } = yield* tickets.create({ title: rank, column: "todo" });
          yield* sql.unsafe("update tickets set rank = ? where id = ?", [
            rank,
            id,
          ]);
          ids.push(id);
        }
        const place = h.way.endsWith("before")
          ? { before: ids[1] as string }
          : { after: ids[0] as string };
        const moved = h.way.startsWith("move")
          ? yield* tickets.create({ title: "Moved", column: "review" })
          : null;
        const { rank } = moved
          ? yield* tickets.move({ id: moved.id, column: "todo", ...place })
          : yield* tickets.create({ title: "New", column: "todo", ...place });
        observe("between", low < rank && rank < high);
        observe("length", rank.length);
      }),
    ),
  check: (_h, trace, length) =>
    differs("crash", SHORTEST_LAW, seen(trace, "crash"), undefined) ??
    differs("between", SHORTEST_LAW, seen(trace, "between"), true) ??
    differs("length", SHORTEST_LAW, seen(trace, "length"), length) ??
    pass,
  calibrations: [
    {
      name: "one character too many",
      law: SHORTEST_LAW,
      history: { fixed: "one step apart" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "length" ? { ...o, value: 3 } : o)),
    },
  ],
});
