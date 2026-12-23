/**
 * This oracle owns one promise about several processes on one store: calls made
 * at the same moment do not mix. It owns `src/core/db.ts`.
 *
 * ```ts
 * // two agents, the same free ticket, the same moment
 * claim({ id: "OB1-1", holder: "ann" }) // → ann holds it
 * claim({ id: "OB1-1", holder: "bob" }) // → already_claimed
 * ```
 *
 * Every agent runs its own process, and there is no server between them. If two
 * calls could mix, two agents would hold one ticket, or two tickets would get
 * one number, and each agent would have been told that its call worked.
 *
 * Several at once: for every set of calls made at the same time, the results and
 * the board are what some one-by-one order of those calls would give. Authority:
 * Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR17 and NFR4;
 * RFC-0003 §3.
 *
 * The model is a small board of its own: who holds each ticket, the order of
 * each column, tags, links and revisions. It plays the calls in every order that
 * keeps each process's own calls in sequence, and collects each pair of results
 * and board that can come out. The driver starts three real processes on one
 * store file and lets them go together. They stay a moment inside each write, so
 * that the others get in the way. What happened must be one of the outcomes of
 * the model. The driver looks that up, because the order that wins differs from
 * run to run and a trace may not.
 *
 * Limits: which order wins depends on the machine, so a run that fails may pass
 * when it is repeated; the failure shows what happened. A store that stays busy
 * for more than two seconds answers `db_busy`, which these short runs never
 * reach. Reads are only made after the calls.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer, Logger } from "effect";
import fc from "fast-check";
import { Boards } from "../../src/core/boards.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { Query } from "../../src/core/query.ts";
import { Tickets } from "../../src/core/tickets.ts";
import { type Run, seen, type Trace } from "./world.ts";

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

const KINDS = [
  "create",
  "move",
  "claim",
  "release",
  "edit",
  "archive",
  "link",
] as const;
const COLUMNS = ["backlog", "done"] as const;
const HOLDERS = ["ann", "bob", "cat"] as const;

export interface AtOnceCall {
  readonly kind: (typeof KINDS)[number];
  readonly ticket: number;
  readonly other: number;
  readonly column: (typeof COLUMNS)[number];
  readonly holder: (typeof HOLDERS)[number];
}

/** The calls of each process. */
type History = readonly (readonly AtOnceCall[])[];

/** The store starts with these tickets, all in `backlog`. */
const START = 3;

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

interface Ticket {
  readonly holder: string | null;
  readonly tags: readonly string[];
  readonly links: readonly string[];
  readonly rev: number;
  readonly archived: boolean;
  /** `action holder`, oldest first. */
  readonly log: readonly string[];
}

interface Board {
  readonly tickets: readonly Ticket[];
  /** Active tickets, top to bottom. */
  readonly backlog: readonly number[];
  readonly done: readonly number[];
}

const FRESH: Ticket = {
  holder: null,
  tags: [],
  links: [],
  rev: 1,
  archived: false,
  log: [],
};

const FIRST: Board = {
  tickets: Array.from({ length: START }, () => FRESH),
  // A new ticket goes to the top.
  backlog: [2, 1, 0],
  done: [],
};

const no = (code: string) => `refused: ${code}`;

/** One call, on a board where nothing else happens. */
const play = (board: Board, c: AtOnceCall): readonly [unknown, Board] => {
  const ticket = board.tickets[c.ticket] as Ticket;
  const change = (at: number, next: Partial<Ticket>, from = board): Board => ({
    ...from,
    tickets: from.tickets.map((t, i) => (i === at ? { ...t, ...next } : t)),
  });
  const without = (n: number): Board => ({
    ...board,
    backlog: board.backlog.filter((t) => t !== n),
    done: board.done.filter((t) => t !== n),
  });
  const end = (action: string) =>
    ticket.holder === null
      ? {}
      : { holder: null, log: [...ticket.log, `${action} ${ticket.holder}`] };
  switch (c.kind) {
    case "create": {
      const n = board.tickets.length;
      return [
        `OB1-${n + 1}`,
        {
          ...board,
          tickets: [...board.tickets, FRESH],
          [c.column]: [n, ...board[c.column]],
        },
      ];
    }
    case "move": {
      if (ticket.archived) return [no("invalid_input"), board];
      const rest = without(c.ticket);
      const moved = { ...rest, [c.column]: [...rest[c.column], c.ticket] };
      // Moving into `done` releases the claim (FR20).
      const next = c.column === "done" ? end("auto-release") : {};
      return [c.column, change(c.ticket, next, moved)];
    }
    case "claim":
      if (ticket.holder !== null && ticket.holder !== c.holder)
        return [no("already_claimed"), board];
      return [
        c.holder,
        change(c.ticket, {
          holder: c.holder,
          log: [
            ...ticket.log,
            `${ticket.holder === null ? "claim" : "re-claim"} ${c.holder}`,
          ],
        }),
      ];
    case "release":
      if (ticket.holder === null) return [no("not_claimed"), board];
      if (ticket.holder !== c.holder) return [no("not_claim_holder"), board];
      return [c.holder, change(c.ticket, end("release"))];
    // Only a move and a link refuse an archived ticket.
    case "edit": {
      if (ticket.tags.includes(c.holder)) return [ticket.rev, board];
      const rev = ticket.rev + 1;
      const tags = [...ticket.tags, c.holder].sort();
      return [rev, change(c.ticket, { rev, tags })];
    }
    // An archived ticket keeps its claim and loses its links.
    case "archive": {
      const gone = change(
        c.ticket,
        { archived: true, links: [] },
        without(c.ticket),
      );
      const of = `OB1-${c.ticket + 1}`;
      return [
        true,
        {
          ...gone,
          tickets: gone.tickets.map((t) => ({
            ...t,
            links: t.links.filter((l) => !l.endsWith(` ${of}`)),
          })),
        },
      ];
    }
    case "link": {
      const other = board.tickets[c.other] as Ticket;
      if (c.ticket === c.other || ticket.archived || other.archived)
        return [no("invalid_input"), board];
      const link = (at: number, text: string, from: Board) => {
        const { links } = from.tickets[at] as Ticket;
        return links.includes(text)
          ? from
          : change(at, { links: [...links, text].sort() }, from);
      };
      return [
        "linked",
        link(
          c.other,
          `is-blocked-by OB1-${c.ticket + 1}`,
          link(c.ticket, `blocks OB1-${c.other + 1}`, board),
        ),
      ];
    }
  }
};

interface Outcome {
  readonly answers: readonly (readonly unknown[])[];
  readonly board: Board;
}

/** Every outcome of playing the calls one by one, as text. */
const model = (history: History): ReadonlySet<string> => {
  const outcomes = new Set<string>();
  const visited = new Set<string>();
  const walk = (outcome: Outcome): void => {
    const text = JSON.stringify(outcome);
    if (visited.has(text)) return;
    visited.add(text);
    let finished = true;
    for (const [i, calls] of history.entries()) {
      const next = calls[outcome.answers[i]?.length ?? 0];
      if (next === undefined) continue;
      finished = false;
      const [answer, board] = play(outcome.board, next);
      walk({
        answers: outcome.answers.map((a, j) => (i === j ? [...a, answer] : a)),
        board,
      });
    }
    if (finished) outcomes.add(text);
  };
  walk({ answers: history.map(() => []), board: FIRST });
  return outcomes;
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

const PROCESSES = 3;

type Worker = ReturnType<typeof startWorker>;

const startWorker = () => {
  let heard: (message: unknown) => void = () => {};
  const next = () =>
    new Promise<unknown>((resolve) => {
      heard = resolve;
    });
  const up = next();
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dirname, "at-once.worker.ts")],
    {
      ipc: (message) => heard(message),
      onExit: (_child, code) => heard(`exit ${code}`),
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, XDG_CONFIG_HOME: "/nonexistent/kb-oracle" },
    },
  );
  child.unref();
  return {
    up,
    /** Sends a message and waits for the reply. */
    ask: (message: unknown) => {
      const reply = next();
      child.send(message);
      return reply;
    },
  };
};

let workers: readonly Worker[] | undefined;

const onStore = <A>(home: string, body: Run<A>): Promise<A> => {
  process.env.KB_HOME = home;
  return Effect.runPromise(
    Effect.scoped(
      Effect.provide(body, Layer.mergeAll(CoreLiveWith(), Logger.layer([]))),
    ) as Effect.Effect<A>,
  );
};

const setUp: Run<void> = Effect.gen(function* () {
  yield* (yield* Boards).create({ name: "Oracle Board" });
  for (let i = 0; i < START; i++)
    yield* (yield* Tickets).create({ title: "Start" });
});

/** Which order wins differs from run to run, so an outcome that fits is recorded as this. */
const FITS = "one of the orders";

/** The whole board, in the shape of the model. */
const look: Run<Board> = Effect.gen(function* () {
  const query = yield* Query;
  const tickets = yield* Tickets;
  const { Claims } = yield* Effect.promise(
    () => import("../../src/core/claims.ts"),
  );
  const claims = yield* Claims;
  const numberOf = (id: string) => Number(id.split("-")[1]) - 1;
  const columns: Record<string, number[]> = { backlog: [], done: [] };
  const all: Ticket[] = [];
  for (const archived of [false, true])
    for (const { id, column } of (yield* query.list({ archived, limit: 200 }))
      .tickets) {
      if (!archived) columns[column]?.push(numberOf(id));
      const t = yield* tickets.get({ id });
      const log = yield* claims.history({ id });
      all[numberOf(id)] = {
        holder: t.claim?.holder ?? null,
        tags: [...t.tags].sort(),
        links: t.links
          .map((l: { type: string; to: string }) => `${l.type} ${l.to}`)
          .sort(),
        rev: t.rev,
        archived: t.archived,
        log: log
          .map(
            (l: { action: string; holder: string }) =>
              `${l.action} ${l.holder}`,
          )
          .reverse(),
      };
    }
  return {
    tickets: all,
    backlog: columns.backlog ?? [],
    done: columns.done ?? [],
  };
});

const driver = async (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  workers ??= Array.from({ length: PROCESSES }, startWorker);
  const home = mkdtempSync(join(tmpdir(), "kb-at-once-oracle-"));
  try {
    const used = workers.slice(0, history.length);
    await Promise.all(used.map((w) => w.up));
    await onStore(home, setUp);
    const ready = await Promise.all(
      used.map((w, i) => w.ask({ home, calls: history[i] })),
    );
    if (ready.some((r) => r !== "ready")) return observe("outcome", ready);
    const replies = await Promise.all(used.map((w) => w.ask("go")));
    const board = await onStore(home, look);
    const outcome = {
      answers: replies.map((r) => (r as { answers?: unknown }).answers ?? r),
      board,
    };
    observe(
      "outcome",
      model(history).has(JSON.stringify(outcome)) ? FITS : outcome,
    );
  } catch (error) {
    observe("crash", String(error));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
};

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "several at once";

const call = (
  kind: AtOnceCall["kind"],
  choice: Partial<AtOnceCall> = {},
): AtOnceCall => ({
  kind,
  ticket: 0,
  other: 1,
  column: "backlog",
  holder: "ann",
  ...choice,
});

/** Each process makes the calls that `calls` gives for its holder. */
const everybody = (
  calls: (holder: AtOnceCall["holder"], n: number) => AtOnceCall[],
): History => HOLDERS.map(calls);

oracleProperty({
  id: "at-once-some-order",
  owns: ["src/core/db.ts#runDbRequest"],
  law: {
    statement:
      "For every set of calls made at the same time, the results and the board are what some one-by-one order of those calls would give.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR17, NFR4; RFC-0003 §3.",
    limits:
      "Which order wins depends on the machine, so a failure may not repeat. Reads are only made after the calls.",
  },
  histories: {
    arbitrary: fc.array(
      fc.array(
        fc.record<AtOnceCall>({
          kind: fc.constantFrom(...KINDS),
          ticket: fc.nat({ max: START - 1 }),
          other: fc.nat({ max: START - 1 }),
          column: fc.constantFrom(...COLUMNS),
          holder: fc.constantFrom(...HOLDERS),
        }),
        { maxLength: 4 },
      ),
      { maxLength: PROCESSES },
    ),
    runs: 30,
    fixedSeeds: [97],
    states: [...KINDS, "three processes"],
    constructed: [
      {
        name: "three claims of one ticket, again and again",
        enters: ["claim", "release", "three processes"],
        build: (): History =>
          everybody((holder) => [
            call("claim", { holder }),
            call("release", { holder }),
            call("claim", { holder }),
            call("release", { holder }),
          ]),
      },
      {
        name: "three processes create in one column",
        enters: ["create"],
        build: (): History =>
          everybody(() => [
            call("create"),
            call("create"),
            call("create"),
            call("create"),
          ]),
      },
      {
        name: "three processes edit one ticket",
        enters: ["edit"],
        build: (): History => everybody((holder) => [call("edit", { holder })]),
      },
      {
        name: "claimed, moved to done and archived together",
        enters: ["claim", "move", "archive"],
        build: (): History => [
          [call("claim"), call("release")],
          [call("move", { column: "done" }), call("move")],
          [call("claim", { holder: "bob" }), call("archive")],
        ],
      },
      {
        name: "moved to the bottom together",
        enters: ["move"],
        build: (): History =>
          everybody((_holder, ticket) => [
            call("move", { ticket }),
            call("move", { ticket, column: "done" }),
            call("move", { ticket }),
          ]),
      },
      {
        name: "archived while it is edited",
        enters: ["archive", "edit"],
        build: (): History => [
          [call("archive"), call("edit")],
          [call("edit", { holder: "bob" }), call("move")],
          [call("claim", { holder: "cat" })],
        ],
      },
      {
        name: "linked while one end is archived",
        enters: ["link", "archive"],
        build: (): History => [
          [call("link"), call("link", { ticket: 1, other: 2 })],
          [call("archive", { ticket: 1 })],
          [call("link", { ticket: 1, other: 0 })],
        ],
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "two claims of one ticket",
        history: [[call("claim")], [call("claim", { holder: "bob" })]],
      },
    ],
  },
  model,
  reached: (history) => [
    ...new Set(history.flat().map((c) => c.kind)),
    ...(history.filter((calls) => calls.length).length === PROCESSES
      ? ["three processes"]
      : []),
  ],
  driver,
  check: (_history, trace, outcomes) => {
    const crash = differs("crash", LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    const outcome = seen(trace, "outcome");
    if (outcome === FITS || outcomes.has(JSON.stringify(outcome))) return pass;
    return (
      differs("outcome", LAW, outcome, {
        "one of": [...outcomes].slice(0, 5).map((o) => JSON.parse(o)),
      }) ?? pass
    );
  },
  calibrations: [
    {
      name: "both claims worked",
      law: LAW,
      history: { fixed: "two claims of one ticket" },
      corrupt: (trace: Trace) =>
        trace.map((o) => ({
          ...o,
          value: {
            answers: [["ann"], ["bob"]],
            board: play(FIRST, call("claim"))[1],
          },
        })),
    },
  ],
});
