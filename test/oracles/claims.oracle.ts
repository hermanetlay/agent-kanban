/**
 * This oracle owns two promises about working on a shared board: everybody can
 * see who holds a ticket and how that came about, and a call that is refused
 * says why and leaves the board as it was. It owns `src/core/claims.ts`, `move`,
 * `moveInTx` and `resolveNeighbour` in `src/core/tickets.ts`, `list`,
 * `requireColumn` and `resolveLinkTypes` in `src/core/query.ts`, and
 * `removeColumn` in `src/core/boards.ts`.
 *
 * ```ts
 * claim({ id, holder: "ann" }) // → ann holds it, from now; again by ann: the clock restarts
 * claim({ id, holder: "bob" }) // → refused with `already_claimed`, and ann still holds it
 * move({ id, column: "done" }) // → nobody holds it: `done` has `auto_release`
 * history({ id }) // → newest first: auto-release, re-claim, claim
 * list({ limit: 0 }) // → refused with `invalid_input`
 * ```
 *
 * Agents share a board without talking to each other. The claim is the only
 * sign that a ticket is taken, so a claim that is lost makes two agents do the
 * same work, and one that stays after the work is done keeps everybody away.
 * The log is how a person finds out afterwards what happened.
 *
 * Claims: for every sequence of claims, releases, moves, archives and column
 * changes, each ticket is held by whoever those calls imply, and its claim log
 * lists every change to the claim. Authority: Decision by Hermanet Lay (GitHub
 * hermanetlay), 2026-12-23; PRD FR5b, FR5c, FR10 and FR18 to FR23a. The rules in
 * short: the first to claim wins; the holder may claim again; only the holder
 * may release, unless it is forced; a move into another column that has
 * `auto_release` at that moment releases, and so does removing a column into
 * one; nothing else does, not a reorder, a flag that is set later, or an archive.
 *
 * Refused calls: for every list, move, claim or release that breaks a documented
 * rule, the call fails with the documented error and nothing on the board
 * changes. Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23;
 * RFC-0004 §5 for the codes, OQ-9, OQ-10, OQ-13, OQ-18, OQ-19, OQ-35 and OQ-55
 * for the rules.
 *
 * The model of the claims is one holder and one list of log entries per ticket.
 * After every call the driver opens every ticket, on both boards, so a change to
 * a ticket the call did not name is seen too. For refused calls the model is the
 * table of rules below: each one names the call and its error. "Nothing changes"
 * is read from the store itself: every row of every table, before and after.
 *
 * Limits: one call at a time; two processes that race for a ticket are not
 * checked here. Each refused call breaks one rule, so which error wins when a
 * call breaks two is not checked. Input of the wrong type, other than a page
 * size and the column of a move, is not generated. Whether a claim is stale is
 * owned by `list.oracle.ts`. The wording of the messages is free.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import fc from "fast-check";
import { Boards, BoardsLive } from "../../src/core/boards.ts";
import {
  type ClaimHistoryEntry,
  type ClaimRecord,
  Claims,
  ClaimsLive,
} from "../../src/core/claims.ts";
import { DbLive } from "../../src/core/db.ts";
import { FaultsNoop } from "../../src/core/faults.ts";
import { LinksLive } from "../../src/core/links.ts";
import { migrate } from "../../src/core/migrations.ts";
import { Query, QueryLive } from "../../src/core/query.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { Tickets, TicketsLive } from "../../src/core/tickets.ts";

process.env.XDG_CONFIG_HOME = "/nonexistent/kb-oracle";

// ---------------------------------------------------------------------------
// The world: the real services on an in-memory store with two boards
// ---------------------------------------------------------------------------

const T0 = Date.parse("2026-12-18T10:00:00Z");
/** The time after so many minutes, as the store writes it (RFC-0002 §3). */
const at = (minute: number) =>
  new Date(T0 + minute * 60_000).toISOString().replace(".000Z", "Z");

const BOARDS = ["OB1", "AB1"] as const;

// biome-ignore lint/suspicious/noExplicitAny: service requirements are provided by `world`
type Run<A> = Effect.Effect<A, any, any>;

const world = (body: Run<void>): Promise<void> => {
  const store = Layer.effectDiscard(migrate).pipe(
    Layer.provideMerge(SqliteLive(":memory:")),
  );
  const layer = Layer.mergeAll(
    BoardsLive,
    TicketsLive,
    QueryLive,
    ClaimsLive,
    LinksLive,
    DbLive,
    FaultsNoop,
    TestClock.layer(),
  ).pipe(Layer.provideMerge(store));
  const program = Effect.gen(function* () {
    yield* TestClock.setTime(T0);
    const boards = yield* Boards;
    yield* boards.create({ name: "Oracle Board" });
    yield* boards.create({ name: "Another Board" });
    yield* body;
  });
  return Effect.runPromise(
    Effect.scoped(Effect.provide(program, layer)) as Effect.Effect<void>,
  );
};

type Trace = ReadonlyArray<{ checkpoint: string; value: unknown }>;

const seen = (trace: Trace, checkpoint: string) =>
  trace.find((o) => o.checkpoint === checkpoint)?.value;

// ---------------------------------------------------------------------------
// Histories and their plan
// ---------------------------------------------------------------------------

/** Holders match exactly, capitals included, up to 200 characters (OQ-18). */
const HOLDERS = ["ann", "Ann", "bob", "x".repeat(200)] as const;
type Holder = (typeof HOLDERS)[number];

const KINDS = [
  "claim",
  "release",
  "force release",
  "release a board",
  "move",
  "archive",
  "flag",
  "remove column",
] as const;
type Kind = (typeof KINDS)[number];

/** Numbers pick from what exists at that point (`pick % length`). */
interface Op {
  readonly kind: Kind;
  readonly ticket: number;
  readonly column: number;
  readonly holder: Holder;
  /** The board, the flag, or the column to move to. */
  readonly other: number;
  /** Minutes that pass before the call. */
  readonly wait: number;
}

interface History {
  /** The column of each ticket on the first board; one more is on the second. */
  readonly columns: readonly number[];
  readonly ops: readonly Op[];
}

type Call = { readonly minute: number } & (
  | {
      readonly kind: "claim" | "release" | "force release";
      readonly ticket: number;
      readonly holder: Holder;
    }
  | {
      readonly kind: "release a board";
      readonly board: number;
      readonly holder: Holder;
    }
  | { readonly kind: "move"; readonly ticket: number; readonly column: string }
  | { readonly kind: "archive"; readonly ticket: number }
  | { readonly kind: "flag"; readonly column: string; readonly on: boolean }
  | {
      readonly kind: "remove column";
      readonly column: string;
      readonly to: string;
    }
);

interface Plan {
  /** Where each ticket starts. The last one is on the second board. */
  readonly start: readonly string[];
  readonly calls: readonly Call[];
}

const COLUMNS = ["backlog", "todo", "in-progress", "review", "done"] as const;

const pick = <T>(from: readonly T[], n: number): T =>
  from[n % from.length] as T;

/** Leaves out what the app refuses for another reason: moving an archived ticket. */
const resolve = (h: History): Plan => {
  const start = [
    ...h.columns.map((c) => pick(COLUMNS, c) as string),
    COLUMNS[0] as string,
  ];
  const second = start.length - 1;
  let columns: string[] = [...COLUMNS];
  const archived = new Set<number>();
  let minute = 0;
  const resolveOp = (op: Op): Call[] => {
    minute += op.wait;
    const ticket = op.ticket % start.length;
    const { holder } = op;
    switch (op.kind) {
      case "claim":
      case "release":
      case "force release":
        return [{ kind: op.kind, minute, ticket, holder }];
      case "release a board":
        return [{ kind: op.kind, minute, board: op.other % 2, holder }];
      case "move": {
        if (archived.has(ticket)) return [];
        // Column changes happen on the first board only.
        const column = pick(ticket === second ? COLUMNS : columns, op.column);
        return [{ kind: op.kind, minute, ticket, column }];
      }
      case "archive":
        archived.add(ticket);
        return [{ kind: op.kind, minute, ticket }];
      case "flag": {
        const column = pick(columns, op.column);
        return [{ kind: op.kind, minute, column, on: op.other % 2 === 0 }];
      }
      case "remove column": {
        const column = pick(columns, op.column);
        const rest = columns.filter((c) => c !== column);
        if (rest.length === 0) return [];
        columns = rest;
        return [{ kind: op.kind, minute, column, to: pick(rest, op.other) }];
      }
    }
  };
  return { start, calls: h.ops.flatMap(resolveOp) };
};

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

type LogEntry = readonly [
  action: string,
  holder: string,
  by: string,
  time: string,
];

interface Held {
  readonly column: string;
  /** Who holds the ticket and since when. */
  readonly claim: { readonly holder: string; readonly since: string } | null;
  /** Newest first. */
  readonly log: readonly LogEntry[];
}

/** What a claim or release answers: each claim it made or ended, or an error. */
type Answer =
  | ReadonlyArray<{
      readonly ticket: number;
      readonly holder: string;
      readonly since: string;
    }>
  | { readonly refused: string; readonly holder: string | null };

interface Step {
  readonly tickets: readonly Held[];
  readonly answer: Answer | null;
  /** What this call showed, for the states a history reaches. */
  readonly state: string | null;
}

const model = ({ start, calls }: Plan): Step[] => {
  let tickets: readonly Held[] = start.map((column) => ({
    column,
    claim: null,
    log: [],
  }));
  const second = start.length - 1;
  let auto = new Set(["done"]);
  const steps: Step[] = [{ tickets, answer: null, state: null }];
  const set = (ticket: number, change: (held: Held) => Partial<Held>) => {
    tickets = tickets.map((held, t) =>
      t === ticket ? { ...held, ...change(held) } : held,
    );
  };
  const end = (
    ticket: number,
    action: string,
    by: string | null,
    now: string,
  ) =>
    set(ticket, ({ claim, log }) =>
      claim === null
        ? {}
        : {
            claim: null,
            log: [[action, claim.holder, by ?? claim.holder, now], ...log],
          },
    );
  const claimOf = (ticket: number) => {
    const claim = tickets[ticket]?.claim;
    return claim ? [{ ticket, ...claim }] : [];
  };

  for (const call of calls) {
    const now = at(call.minute);
    let answer: Answer | null = null;
    let state: string | null = null;
    switch (call.kind) {
      case "claim": {
        const { ticket, holder } = call;
        const held = tickets[ticket]?.claim ?? null;
        if (held !== null && held.holder !== holder) {
          answer = { refused: "already_claimed", holder: held.holder };
          state = "a claim on a held ticket";
          break;
        }
        const action = held === null ? "claim" : "re-claim";
        set(ticket, ({ log }) => ({
          claim: { holder, since: now },
          log: [[action, holder, holder, now], ...log],
        }));
        answer = claimOf(ticket);
        state = action;
        break;
      }
      case "release":
      case "force release": {
        const { ticket, holder } = call;
        const held = tickets[ticket]?.claim ?? null;
        const force = call.kind === "force release";
        if (held === null) {
          answer = { refused: "not_claimed", holder: null };
          state = "a release of a free ticket";
        } else if (!force && held.holder !== holder) {
          answer = { refused: "not_claim_holder", holder: held.holder };
          state = "a release by somebody else";
        } else {
          answer = claimOf(ticket);
          end(ticket, force ? "force-release" : "release", holder, now);
          state = call.kind;
        }
        break;
      }
      case "release a board": {
        const on = tickets
          .map((_, ticket) => ticket)
          .filter((ticket) => (ticket === second) === (call.board === 1));
        answer = on.flatMap(claimOf);
        for (const ticket of on) end(ticket, "force-release", call.holder, now);
        if (answer.length > 1) state = "two claims released with their board";
        break;
      }
      case "move": {
        const { ticket, column } = call;
        const held = tickets[ticket] as Held;
        const releases =
          held.column !== column &&
          (ticket === second ? column === "done" : auto.has(column));
        if (held.claim !== null)
          state = releases
            ? "a move that releases"
            : auto.has(column)
              ? "a reorder where moves release"
              : "a move that keeps the claim";
        if (releases) end(ticket, "auto-release", null, now);
        set(ticket, () => ({ column }));
        break;
      }
      case "archive":
        if (tickets[call.ticket]?.claim) state = "a claimed ticket is archived";
        break;
      case "flag":
        auto = new Set([...auto].filter((c) => c !== call.column));
        if (call.on) auto.add(call.column);
        if (
          call.on &&
          tickets.some(
            (t, i) => i !== second && t.claim && t.column === call.column,
          )
        )
          state = "a flag set around a claim";
        break;
      case "remove column":
        for (const [ticket, held] of tickets.entries()) {
          if (ticket === second || held.column !== call.column) continue;
          if (auto.has(call.to)) {
            if (held.claim) state = "a removed column that releases";
            end(ticket, "auto-release", null, now);
          }
          set(ticket, () => ({ column: call.to }));
        }
        auto.delete(call.column);
        break;
    }
    steps.push({ tickets, answer, state });
  }
  return steps;
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

/** Creates the tickets and returns their IDs. */
const setUp = (start: readonly string[]): Run<readonly string[]> =>
  Effect.gen(function* () {
    const tickets = yield* Tickets;
    const ids: string[] = [];
    for (const [ticket, column] of start.entries())
      ids[ticket] = (yield* tickets.create({
        board: ticket === start.length - 1 ? BOARDS[1] : BOARDS[0],
        title: `Ticket ${ticket}`,
        column,
      })).id;
    return ids;
  });

interface Refusal {
  readonly code?: string;
  readonly _tag: string;
  readonly holder?: string;
}

const makeCall = (call: Call, ids: readonly string[]): Run<Answer | null> =>
  Effect.gen(function* () {
    const boards = yield* Boards;
    const tickets = yield* Tickets;
    const claims = yield* Claims;
    const shown = (records: readonly ClaimRecord[]) =>
      records.map((r) => ({
        ticket: ids.indexOf(r.ticket_id),
        holder: r.holder,
        since: r.claimed_at,
      }));
    const answer = (effect: Run<ClaimRecord | ClaimRecord[]>) =>
      Effect.match(effect, {
        onSuccess: (r): Answer => shown(Array.isArray(r) ? r : [r]),
        onFailure: (e: Refusal): Answer => ({
          refused: e.code ?? e._tag,
          holder: e.holder ?? null,
        }),
      });
    const id = "ticket" in call ? (ids[call.ticket] as string) : "";
    const board = BOARDS[0];
    switch (call.kind) {
      case "claim":
        return yield* answer(claims.claim({ id, holder: call.holder }));
      case "release":
        return yield* answer(claims.release({ id, holder: call.holder }));
      case "force release":
        return yield* answer(
          claims.release({ id, holder: call.holder, force: true }),
        );
      case "release a board":
        return yield* answer(
          claims.releaseBoard({
            board: BOARDS[call.board] as string,
            holder: call.holder,
          }),
        );
      case "move":
        yield* tickets.move({ id, column: call.column });
        return null;
      case "archive":
        yield* tickets.archive({ id });
        return null;
      case "flag":
        yield* boards.setColumnFlags({
          board,
          column: call.column,
          auto_release: call.on,
        });
        return null;
      case "remove column":
        yield* boards.removeColumn({
          board,
          column: call.column,
          move_to: call.to,
        });
        return null;
    }
  });

/** Makes the calls, each at its own time. */
const makeCalls = (
  calls: readonly Call[],
  ids: readonly string[],
  after: (step: number, answer: Answer | null) => Run<void>,
): Run<void> =>
  Effect.gen(function* () {
    for (const [i, call] of calls.entries()) {
      yield* TestClock.setTime(T0 + call.minute * 60_000);
      yield* after(i + 1, yield* makeCall(call, ids));
    }
  });

const driver = (
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      const claims = yield* Claims;
      const ids = yield* setUp(plan.start);
      const look = (step: number, answer: Answer | null) =>
        Effect.gen(function* () {
          const board: Held[] = [];
          for (const id of ids) {
            const { column, claim } = yield* tickets.get({ id });
            const log: ClaimHistoryEntry[] = yield* claims.history({ id });
            board.push({
              column,
              claim: claim && { holder: claim.holder, since: claim.claimed_at },
              log: log.map((e) => [e.action, e.holder, e.performed_by, e.at]),
            });
          }
          observe(`answer-${step}`, answer);
          observe(`tickets-${step}`, board);
        });
      yield* look(0, null);
      yield* makeCalls(plan.calls, ids, look);
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// Claims: the oracle
// ---------------------------------------------------------------------------

const opArb: fc.Arbitrary<Op> = fc.record<Op>({
  kind: fc.constantFrom<Kind[]>(
    // Repeated entries are weights: without claims there is nothing to see.
    "claim",
    "claim",
    "claim",
    "move",
    "move",
    ...KINDS.filter((kind) => kind !== "claim" && kind !== "move"),
  ),
  ticket: fc.nat({ max: 4 }),
  column: fc.nat({ max: 4 }),
  holder: fc.constantFrom<Holder[]>(...HOLDERS),
  other: fc.nat({ max: 4 }),
  wait: fc.nat({ max: 40 }),
});

const historyArb: fc.Arbitrary<History> = fc.record<History>({
  columns: fc.array(fc.nat({ max: 4 }), { maxLength: 4 }),
  ops: fc.array(opArb, { maxLength: 16 }),
});

const op = (kind: Kind, choice: Partial<Op> = {}): Op => ({
  kind,
  ticket: 0,
  column: 0,
  holder: "ann",
  other: 0,
  wait: 1,
  ...choice,
});

/** Two tickets in `todo` and one in `review`. */
const story = (...ops: readonly Op[]): History => ({ columns: [1, 1, 3], ops });

const [TODO, REVIEW, DONE] = [1, 3, 4] as const;

const STATES = [
  "claim",
  "re-claim",
  "a claim on a held ticket",
  "release",
  "force release",
  "a release of a free ticket",
  "a release by somebody else",
  "two claims released with their board",
  "a move that releases",
  "a move that keeps the claim",
  "a reorder where moves release",
  "a claimed ticket is archived",
  "a flag set around a claim",
  "a removed column that releases",
] as const;

const LAW = "claims";

oracleProperty({
  id: "claims-holder-and-log",
  owns: [
    "src/core/claims.ts",
    "src/core/tickets.ts#move",
    "src/core/tickets.ts#moveInTx",
    "src/core/boards.ts#removeColumn",
  ],
  law: {
    statement:
      "For every sequence of claims, releases, moves, archives and column changes, each ticket is held by whoever those calls imply, and its claim log lists every change to the claim.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR5b, FR5c, FR10, FR18 to FR23a; RFC-0003 §4.",
    limits:
      "One call at a time; races between processes are not checked. Whether a claim is stale is owned by list.oracle.ts.",
  },
  histories: {
    arbitrary: historyArb,
    runs: 80,
    fixedSeeds: [61],
    states: [...STATES],
    constructed: [
      {
        name: "claimed, claimed again, refused to somebody else, released",
        enters: [
          "claim",
          "re-claim",
          "a claim on a held ticket",
          "a release by somebody else",
          "release",
          "a release of a free ticket",
        ],
        build: (): History =>
          story(
            op("claim"),
            op("claim", { wait: 40 }),
            op("claim", { holder: "bob" }),
            op("claim", { holder: "Ann" }),
            op("release", { holder: "Ann" }),
            op("release"),
            op("release"),
            op("claim", { holder: HOLDERS[3] }),
          ),
      },
      {
        name: "forced by somebody else",
        enters: ["force release"],
        build: (): History =>
          story(op("claim"), op("force release", { holder: "bob" })),
      },
      {
        name: "one board released, the other one not",
        enters: ["two claims released with their board"],
        build: (): History =>
          story(
            op("claim"),
            op("claim", { ticket: 1, holder: "bob" }),
            op("claim", { ticket: 3 }),
            op("release a board", { holder: "bob" }),
          ),
      },
      {
        name: "moved to review, then to done",
        enters: ["a move that keeps the claim", "a move that releases"],
        build: (): History =>
          story(
            op("claim"),
            op("claim", { ticket: 1 }),
            op("move", { column: REVIEW }),
            op("move", { column: DONE }),
          ),
      },
      {
        name: "claimed in done, then reordered there",
        enters: ["a reorder where moves release"],
        build: (): History =>
          story(
            op("move", { column: DONE }),
            op("claim"),
            op("move", { column: DONE }),
          ),
      },
      {
        name: "a flag set around a claim, then cleared from done",
        enters: ["a flag set around a claim", "a move that keeps the claim"],
        build: (): History =>
          story(
            op("claim"),
            op("flag", { column: TODO, other: 0 }),
            op("flag", { column: DONE, other: 1 }),
            op("move", { column: DONE }),
          ),
      },
      {
        name: "a claimed ticket is archived, then claimed by its holder",
        enters: ["a claimed ticket is archived", "re-claim"],
        build: (): History => story(op("claim"), op("archive"), op("claim")),
      },
      {
        name: "a column is removed into done, archived tickets included",
        enters: ["a removed column that releases"],
        build: (): History =>
          story(
            op("claim"),
            op("claim", { ticket: 1, holder: "bob" }),
            op("archive", { ticket: 1 }),
            op("claim", { ticket: 2 }),
            // The columns that are left: backlog, in-progress, review, done.
            op("remove column", { column: TODO, other: 3 }),
          ),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "claimed and moved to done",
        history: story(op("claim"), op("move", { column: DONE })),
      },
    ],
  },
  resolve,
  model,
  reached: (plan) => [
    ...new Set(model(plan).flatMap(({ state }) => (state ? [state] : []))),
  ],
  driver,
  check: (_plan, trace, steps) => {
    const crash = differs("crash", LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, { tickets, answer }] of steps.entries()) {
      const wrong =
        differs(`answer-${i}`, LAW, seen(trace, `answer-${i}`), answer) ??
        differs(`tickets-${i}`, LAW, seen(trace, `tickets-${i}`), tickets);
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the claim stays after the move to done",
      law: LAW,
      history: { fixed: "claimed and moved to done" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "tickets-2"
            ? { ...o, value: seen(trace, "tickets-1") }
            : o,
        ),
    },
    {
      name: "the log misses the last change",
      law: LAW,
      history: { fixed: "claimed and moved to done" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "tickets-2"
            ? {
                ...o,
                value: (o.value as Held[]).map((t) => ({
                  ...t,
                  log: t.log.slice(1),
                })),
              }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Refused calls: the rules
// ---------------------------------------------------------------------------

/** What a rule needs from the board, as ticket IDs. */
interface Cast {
  readonly ticket: string;
  readonly neighbour: string;
}

interface Rule {
  readonly error: string;
  /** How many boards the store must have. Any number will do if left out. */
  readonly boards?: 1 | 2;
  /** Which tickets the call names; a rule is left out when the board has none. */
  readonly ticket?: (t: Held & Flags) => boolean;
  readonly neighbour?: (t: Held & Flags, ticket: Held & Flags) => boolean;
  readonly call: (cast: Cast) => Run<unknown>;
}

interface Flags {
  readonly index: number;
  readonly archived: boolean;
  readonly second: boolean;
}

const list = (input: object): Run<unknown> =>
  Effect.flatMap(Query, (query) => query.list(input));
const move = (input: { id: string } & Record<string, unknown>): Run<unknown> =>
  Effect.flatMap(Tickets, (tickets) => tickets.move(input));
const claim = (id: string, holder: string): Run<unknown> =>
  Effect.flatMap(Claims, (claims) => claims.claim({ id, holder }));
const release = (id: string, holder: string, force = false): Run<unknown> =>
  Effect.flatMap(Claims, (claims) => claims.release({ id, holder, force }));

const board = BOARDS[0];
const active = (t: Flags) => !t.archived;
const other = (t: Flags, ticket: Flags) => t.index !== ticket.index;
const MISSING = `${board}-999`;
/** Nobody in a history has this name. */
const STRANGER = "carol";

/** Every rule the law speaks about, with a call that breaks only that rule. */
const RULES: Readonly<Record<string, Rule>> = {
  ...Object.fromEntries(
    [0, -1, 201, 1.5, Number.NaN, "5"].map((limit) => [
      `list: a page size of ${typeof limit} ${limit}`,
      { error: "invalid_input", call: () => list({ board, limit }) },
    ]),
  ),
  "list: no board, with two boards": {
    error: "board_required",
    boards: 2,
    call: () => list({}),
  },
  "list: an unknown board": {
    error: "board_not_found",
    call: () => list({ board: "ZZ9" }),
  },
  "list: an unknown column": {
    error: "column_not_found",
    call: () => list({ board, column: "nowhere" }),
  },
  "list: an unknown link type": {
    error: "reltype_not_found",
    call: () => list({ board, has_link: ["blocks", "nothing"] }),
  },
  "list: an unknown link type to leave out": {
    error: "reltype_not_found",
    call: () => list({ board, no_link: ["nothing"] }),
  },
  "move: a missing ticket": {
    error: "ticket_not_found",
    call: () => move({ id: MISSING }),
  },
  "move: a malformed ID": {
    error: "invalid_input",
    call: () => move({ id: `${board}-0` }),
  },
  "move: an archived ticket": {
    error: "invalid_input",
    ticket: (t) => t.archived,
    call: ({ ticket }) => move({ id: ticket }),
  },
  "move: an unknown column": {
    error: "column_not_found",
    ticket: active,
    call: ({ ticket }) => move({ id: ticket, column: "nowhere" }),
  },
  "move: both before and after": {
    error: "invalid_input",
    ticket: active,
    neighbour: (t, ticket) =>
      active(t) &&
      other(t, ticket) &&
      t.second === ticket.second &&
      t.column === ticket.column,
    call: ({ ticket, neighbour }) =>
      move({ id: ticket, before: neighbour, after: neighbour }),
  },
  "move: a position": {
    error: "invalid_input",
    ticket: active,
    call: ({ ticket }) => move({ id: ticket, position: 0 }),
  },
  "move: a column that is a number": {
    error: "invalid_input",
    ticket: active,
    call: ({ ticket }) => move({ id: ticket, column: 5 }),
  },
  "move: before itself": {
    error: "invalid_input",
    ticket: active,
    call: ({ ticket }) => move({ id: ticket, before: ticket }),
  },
  "move: after a missing ticket": {
    error: "ticket_not_found",
    ticket: active,
    call: ({ ticket }) => move({ id: ticket, after: MISSING }),
  },
  "move: before an archived ticket": {
    error: "invalid_input",
    ticket: active,
    neighbour: (t, ticket) =>
      t.archived && t.second === ticket.second && t.column === ticket.column,
    call: ({ ticket, neighbour }) => move({ id: ticket, before: neighbour }),
  },
  "move: after a ticket in another column": {
    error: "invalid_input",
    ticket: active,
    neighbour: (t, ticket) =>
      active(t) && t.second === ticket.second && t.column !== ticket.column,
    call: ({ ticket, neighbour }) => move({ id: ticket, after: neighbour }),
  },
  "move: after a ticket on another board": {
    error: "invalid_input",
    ticket: active,
    neighbour: (t, ticket) =>
      active(t) && t.second !== ticket.second && t.column === ticket.column,
    call: ({ ticket, neighbour }) => move({ id: ticket, after: neighbour }),
  },
  "claim: a ticket somebody holds": {
    error: "already_claimed",
    ticket: (t) => t.claim !== null,
    call: ({ ticket }) => claim(ticket, STRANGER),
  },
  "claim: a missing ticket": {
    error: "ticket_not_found",
    call: () => claim(MISSING, STRANGER),
  },
  "claim: a malformed ID": {
    error: "invalid_input",
    call: () => claim("ticket", STRANGER),
  },
  "claim: no holder": {
    error: "invalid_input",
    ticket: () => true,
    call: ({ ticket }) => claim(ticket, ""),
  },
  "claim: a holder of 201 characters": {
    error: "invalid_input",
    ticket: (t) => t.claim === null,
    call: ({ ticket }) => claim(ticket, "x".repeat(201)),
  },
  "release: a ticket somebody else holds": {
    error: "not_claim_holder",
    ticket: (t) => t.claim !== null,
    call: ({ ticket }) => release(ticket, STRANGER),
  },
  "release: a free ticket": {
    error: "not_claimed",
    ticket: (t) => t.claim === null,
    call: ({ ticket }) => release(ticket, STRANGER),
  },
  "release: a free ticket, forced": {
    error: "not_claimed",
    ticket: (t) => t.claim === null,
    call: ({ ticket }) => release(ticket, STRANGER, true),
  },
  "release: a missing ticket": {
    error: "ticket_not_found",
    call: () => release(MISSING, STRANGER),
  },
  "release: no holder": {
    error: "invalid_input",
    ticket: (t) => t.claim !== null,
    call: ({ ticket }) => release(ticket, "", true),
  },
  "release: a board without naming it": {
    error: "board_required",
    boards: 2,
    call: () =>
      Effect.flatMap(Claims, (claims) =>
        claims.releaseBoard({ holder: STRANGER }),
      ),
  },
  "release: the only board, without naming it": {
    error: "board_required",
    boards: 1,
    call: () =>
      Effect.flatMap(Claims, (claims) =>
        claims.releaseBoard({ holder: STRANGER }),
      ),
  },
  "release: an unknown board": {
    error: "board_not_found",
    call: () =>
      Effect.flatMap(Claims, (claims) =>
        claims.releaseBoard({ board: "ZZ9", holder: STRANGER }),
      ),
  },
  "release: a board with no holder": {
    error: "invalid_input",
    call: () =>
      Effect.flatMap(Claims, (claims) =>
        claims.releaseBoard({ board, holder: "" }),
      ),
  },
};

const RULE_NAMES = Object.keys(RULES);

// ---------------------------------------------------------------------------
// Refused calls: the oracle
// ---------------------------------------------------------------------------

interface RefusedHistory extends History {
  /** The second board is deleted before the rules are broken. */
  readonly oneBoard: boolean;
  /** Which rules to break, on which tickets. */
  readonly breaks: ReadonlyArray<{
    readonly rule: string;
    readonly ticket: number;
    readonly neighbour: number;
  }>;
}

interface RefusedPlan extends Plan {
  readonly oneBoard: boolean;
  readonly breaks: ReadonlyArray<{
    readonly rule: string;
    readonly ticket: number;
    readonly neighbour: number;
  }>;
}

/** Picks tickets that fit each rule, from the board the calls leave behind. */
const resolveRefused = (h: RefusedHistory): RefusedPlan => {
  const plan = resolve(h);
  const archived = new Set(
    plan.calls.flatMap((c) => (c.kind === "archive" ? [c.ticket] : [])),
  );
  const board = (model(plan).at(-1) as Step).tickets
    .map((held, index) => ({
      ...held,
      index,
      archived: archived.has(index),
      second: index === plan.start.length - 1,
    }))
    .filter((t) => !(h.oneBoard && t.second));
  return {
    ...plan,
    oneBoard: h.oneBoard,
    breaks: h.breaks.flatMap(({ rule, ticket, neighbour }) => {
      const { boards, ticket: fits, neighbour: fitsNext } = RULES[rule] as Rule;
      if (boards !== undefined && boards !== (h.oneBoard ? 1 : 2)) return [];
      // Every pair that fits, so that a rule is left out only when none does.
      const pairs = board
        .filter((t) => fits?.(t) ?? true)
        .flatMap((t) =>
          fitsNext
            ? board.filter((n) => fitsNext(n, t)).map((n) => [t.index, n.index])
            : [[t.index, t.index]],
        );
      if (pairs.length === 0) return [];
      const [chosen, next] = pick(pairs, ticket + neighbour) as [
        number,
        number,
      ];
      return [{ rule, ticket: chosen, neighbour: next }];
    }),
  };
};

/** Every row of every table, as the store holds it. */
const everything: Run<string> = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql.unsafe<{ name: string }>(
    "select name from sqlite_master where type = 'table' order by name",
  );
  const rows: unknown[] = [];
  for (const { name } of tables)
    rows.push([name, yield* sql.unsafe(`select * from "${name}"`)]);
  return JSON.stringify(rows);
});

const REFUSED_LAW = "refused calls";

/** One ticket that is held, one that is free, and one that is archived, in `todo`. */
const breaking = (...rules: readonly string[]): RefusedHistory => ({
  // The ticket on the second board is in `backlog`.
  columns: [1, 1, 1, rules.some((rule) => /another board/.test(rule)) ? 0 : 3],
  ops: [op("claim"), op("archive", { ticket: 2 })],
  oneBoard: rules.some((rule) => RULES[rule]?.boards === 1),
  breaks: rules.map((rule) => ({ rule, ticket: 0, neighbour: 0 })),
});

oracleProperty({
  id: "claims-refused-calls",
  owns: [
    "src/core/claims.ts",
    "src/core/tickets.ts#move",
    "src/core/tickets.ts#moveInTx",
    "src/core/tickets.ts#resolveNeighbour",
    "src/core/query.ts#list",
    "src/core/query.ts#requireColumn",
    "src/core/query.ts#resolveLinkTypes",
  ],
  law: {
    statement:
      "For every list, move, claim or release that breaks a documented rule, the call fails with the documented error and nothing on the board changes.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. RFC-0004 §5; OQ-9, OQ-10, OQ-11, OQ-13, OQ-18, OQ-19, OQ-35, OQ-55.",
    limits:
      "Each call breaks one rule. Input of the wrong type is not generated, except for a page size and the column of a move. The wording of a message is not checked. Cursors are owned by list.oracle.ts.",
  },
  histories: {
    arbitrary: fc.record<RefusedHistory>({
      columns: fc.array(fc.nat({ max: 4 }), { maxLength: 4 }),
      ops: fc.array(opArb, { maxLength: 8 }),
      oneBoard: fc.boolean(),
      breaks: fc.array(
        fc.record({
          rule: fc.constantFrom(...RULE_NAMES),
          ticket: fc.nat({ max: 4 }),
          neighbour: fc.nat({ max: 4 }),
        }),
        { maxLength: 8 },
      ),
    }),
    runs: 60,
    fixedSeeds: [67],
    states: RULE_NAMES,
    constructed: RULE_NAMES.map((rule) => ({
      name: rule,
      enters: [rule],
      build: (): RefusedHistory => breaking(rule),
    })),
    bases: 1,
    fixed: [
      {
        name: "a claim on a held ticket",
        history: breaking("claim: a ticket somebody holds"),
      },
    ],
  },
  resolve: resolveRefused,
  model: (plan) => plan.breaks.map(({ rule }) => (RULES[rule] as Rule).error),
  reached: (plan) => [...new Set(plan.breaks.map(({ rule }) => rule))],
  driver: (plan, observe) =>
    world(
      Effect.gen(function* () {
        const ids = yield* setUp(plan.start);
        yield* makeCalls(plan.calls, ids, () => Effect.void);
        if (plan.oneBoard) yield* (yield* Boards).delete({ board: BOARDS[1] });
        // Time passes, so that a call that writes the time is seen.
        yield* TestClock.adjust("1 hour");
        for (const [i, { rule, ticket, neighbour }] of plan.breaks.entries()) {
          const before = yield* everything;
          observe(
            `error-${i}`,
            yield* Effect.match(
              (RULES[rule] as Rule).call({
                ticket: ids[ticket] as string,
                neighbour: ids[neighbour] as string,
              }),
              {
                onSuccess: () => "no error",
                onFailure: (e: Refusal) => e.code ?? e._tag,
              },
            ),
          );
          observe(`same-${i}`, (yield* everything) === before);
        }
      }),
    ).catch((error: unknown) => {
      observe("crash", String(error));
    }),
  check: (_plan, trace, errors) => {
    const crash = differs(
      "crash",
      REFUSED_LAW,
      seen(trace, "crash"),
      undefined,
    );
    if (crash) return crash;
    for (const [i, error] of errors.entries()) {
      const wrong =
        differs(`error-${i}`, REFUSED_LAW, seen(trace, `error-${i}`), error) ??
        differs(`same-${i}`, REFUSED_LAW, seen(trace, `same-${i}`), true);
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the call is accepted",
      law: REFUSED_LAW,
      history: { fixed: "a claim on a held ticket" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "error-0" ? { ...o, value: "no error" } : o,
        ),
    },
    {
      name: "the call is refused, but something changed",
      law: REFUSED_LAW,
      history: { fixed: "a claim on a held ticket" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "same-0" ? { ...o, value: false } : o,
        ),
    },
  ],
});
