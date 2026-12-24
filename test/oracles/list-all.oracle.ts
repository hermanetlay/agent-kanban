/**
 * This oracle owns one promise about `kb ticket list --all`: it is one look at the
 * board. It owns `listAll` and `read` in
 * `src/core/query.ts`.
 *
 * ```sh
 * kb ticket list --all   # while somebody moves LP1-60 from the bottom to the top
 * # → LP1-60 once, at the bottom or at the top; never missing, never twice
 * ```
 *
 * "All" is a strong word: whoever asks for it stops looking. When the board is read
 * in parts, a ticket that moves in between can be missing or listed twice, and
 * nothing says so. An agent then never starts the ticket it did not see.
 *
 * One moment: for every `kb ticket list --all`, the answer is the board as it was at
 * one single moment. Authority: Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-24; PRD FR22a lets a cursor skip or repeat a ticket that moved, and `--all`
 * has no cursor.
 *
 * A history is a board, a filter, and changes with the moment of each. The driver runs
 * the real command on a real store file. A second connection makes a change just
 * before a statement of the command reaches the database, so a change can land
 * between any two reads. The model is a plain board: a list of tickets for each
 * column. It plays the changes one by one and keeps every board on the way. The
 * answer must be one of those boards, whole: the same tickets in the same order, with
 * the title, column and holder of that moment.
 *
 * Limits: which of the moments it was is free. `--all` with `--cursor` starts after the
 * cursor, and has a test but no law. The question of `kb board delete` looks at the
 * active and at the archived tickets, which are two moments. What each filter means
 * is owned by list.oracle.ts.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer, Logger, ManagedRuntime } from "effect";
import { SqlClient, Statement } from "effect/sql";
import fc from "fast-check";
import { run } from "../../src/adapters/cli/index.ts";
import { KanbanClient } from "../../src/client/index.ts";
import { Boards } from "../../src/core/boards.ts";
import { Claims } from "../../src/core/claims.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { Tickets } from "../../src/core/tickets.ts";
import { pick, type Run, seen, type Trace } from "./world.ts";

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

/** Small, more than one page, and more than the largest page: 220 of 275 are listed. */
const SIZES = [4, 75, 275] as const;
const VIEWS = ["board", "column", "claimed", "archived"] as const;
const KINDS = [
  "move",
  "move before",
  "create",
  "archive",
  "purge",
  "retitle",
  "reorder column",
] as const;
const COLUMNS = ["backlog", "todo", "in-progress", "review", "done"];

/** Numbers pick from what there is at that moment. */
interface Change {
  readonly kind: (typeof KINDS)[number];
  /** The change is made just before this statement of the command. */
  readonly at: number;
  readonly ticket: number;
  readonly target: number;
}

interface History {
  readonly size: (typeof SIZES)[number];
  readonly view: (typeof VIEWS)[number];
  readonly changes: readonly Change[];
}

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

interface Ticket {
  readonly id: string;
  readonly title: string;
  readonly holder: string | null;
}

interface Board {
  /** The columns in order, each with its active tickets from top to bottom. */
  readonly columns: readonly (readonly [string, readonly Ticket[]])[];
  /** Archived tickets keep their column. */
  readonly archived: readonly (Ticket & { readonly column: string })[];
  readonly made: number;
}

type Call =
  | { readonly kind: "move"; readonly id: string; readonly column: string }
  | {
      readonly kind: "move before";
      readonly id: string;
      readonly column: string;
      readonly before: string;
    }
  | { readonly kind: "create"; readonly column: string }
  | { readonly kind: "archive"; readonly id: string }
  | { readonly kind: "purge"; readonly id: string }
  | { readonly kind: "retitle"; readonly id: string }
  | {
      readonly kind: "reorder column";
      readonly column: string;
      readonly position: number;
    };

const isClaimed = (n: number) => n % 4 !== 0;
const startsArchived = (h: History, n: number) =>
  h.view === "archived" ? n % 5 !== 0 : n % 5 === 0;
const startColumn = (n: number) => pick(["backlog", "todo", "review"], n);

const first = (h: History): Board => {
  const all = Array.from({ length: h.size }, (_, i) => i + 1);
  const ticket = (n: number): Ticket => ({
    id: `OB1-${n}`,
    title: `Ticket ${n}`,
    holder: isClaimed(n) ? "ann" : null,
  });
  return {
    columns: COLUMNS.map((column) => [
      column,
      all
        .filter((n) => startColumn(n) === column && !startsArchived(h, n))
        .map(ticket)
        // A new ticket goes to the top.
        .reverse(),
    ]),
    archived: all
      .filter((n) => startsArchived(h, n))
      .map((n) => ({ ...ticket(n), column: startColumn(n) })),
    made: h.size,
  };
};

/** The call that a change makes on this board, or null when there is no ticket for it. */
const callOf = (board: Board, change: Change): Call | null => {
  const column = pick(COLUMNS, change.target);
  if (change.kind === "create") return { kind: "create", column };
  if (change.kind === "reorder column")
    return {
      kind: "reorder column",
      column: pick(COLUMNS, change.ticket),
      position: change.target % COLUMNS.length,
    };
  const active = board.columns.flatMap(([name, tickets]) =>
    tickets.map((t) => ({ id: t.id, column: name })),
  );
  if (active.length === 0) return null;
  const { id } = pick(active, change.ticket);
  if (change.kind === "move") return { kind: "move", id, column };
  if (change.kind === "move before") {
    const next = pick(active, change.target);
    return next.id === id
      ? null
      : { kind: "move before", id, column: next.column, before: next.id };
  }
  return { kind: change.kind, id };
};

const play = (board: Board, call: Call): Board => {
  const change = (
    f: (tickets: readonly Ticket[], column: string) => readonly Ticket[],
  ) => board.columns.map(([name, ts]) => [name, f(ts, name)] as const);
  if (call.kind === "create") {
    const made = board.made + 1;
    const ticket = { id: `OB1-${made}`, title: "New", holder: null };
    return {
      ...board,
      made,
      columns: change((ts, c) => (c === call.column ? [ticket, ...ts] : ts)),
    };
  }
  if (call.kind === "reorder column") {
    const moved = board.columns.filter(([name]) => name === call.column);
    const rest = board.columns.filter(([name]) => name !== call.column);
    return { ...board, columns: rest.toSpliced(call.position, 0, ...moved) };
  }
  if (call.kind === "retitle")
    return {
      ...board,
      columns: change((ts) =>
        ts.map((t) => (t.id === call.id ? { ...t, title: "Retitled" } : t)),
      ),
    };
  const [from, ticket] = board.columns
    .flatMap(([name, ts]) => ts.map((t) => [name, t] as const))
    .find(([, t]) => t.id === call.id) as readonly [string, Ticket];
  const without = change((ts) => ts.filter((t) => t.id !== call.id));
  if (call.kind === "purge") return { ...board, columns: without };
  if (call.kind === "archive")
    return {
      ...board,
      columns: without,
      archived: [...board.archived, { ...ticket, column: from }],
    };
  // Moving a ticket into `done` ends its claim (FR20).
  const moved = call.column === "done" ? { ...ticket, holder: null } : ticket;
  return {
    ...board,
    columns: without.map(([name, ts]) => {
      if (name !== call.column) return [name, ts] as const;
      const at =
        call.kind === "move"
          ? ts.length
          : ts.findIndex((t) => t.id === call.before);
      return [name, ts.toSpliced(at, 0, moved)] as const;
    }),
  };
};

interface Row extends Ticket {
  readonly column: string;
}

const numberOf = (t: Ticket) => Number(t.id.split("-")[1]);

/** What `--all` shows of a board that stands still. */
const listed = (board: Board, view: History["view"]): readonly Row[] => {
  if (view === "archived")
    return [...board.archived].sort((a, b) => numberOf(a) - numberOf(b));
  return board.columns
    .flatMap(([column, ts]) => ts.map((t) => ({ ...t, column })))
    .filter((t) => view !== "column" || t.column === "todo")
    .filter((t) => view !== "claimed" || t.holder !== null);
};

interface Plan extends History {
  readonly calls: readonly { readonly at: number; readonly call: Call }[];
  /** The answer before any change, after the first one, and so on. */
  readonly moments: readonly (readonly Row[])[];
}

const resolve = (h: History): Plan => {
  let board = first(h);
  const calls: { at: number; call: Call }[] = [];
  const moments = [listed(board, h.view)];
  for (const change of [...h.changes].sort((a, b) => a.at - b.at)) {
    const call = callOf(board, change);
    if (call === null) continue;
    board = play(board, call);
    calls.push({ at: change.at, call });
    moments.push(listed(board, h.view));
  }
  return { ...h, calls, moments };
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

/**
 * Runs `first` before every statement. The queries of reylo read `raw` and switch the
 * hook of the library off, so those are wrapped by hand.
 */
const interrupted = (first: Effect.Effect<void>) =>
  Layer.mergeAll(
    Layer.succeed(Statement.CurrentTransformer, (sql) => Effect.as(first, sql)),
    Layer.effect(
      SqlClient.SqlClient,
      Effect.map(
        SqlClient.SqlClient,
        (client) =>
          new Proxy(client, {
            get: (target, key, receiver) =>
              key === "unsafe"
                ? (...args: Parameters<typeof client.unsafe>) =>
                    new Proxy(client.unsafe(...args), {
                      get: (statement, part) =>
                        part === "raw"
                          ? Effect.andThen(first, statement.raw)
                          : Reflect.get(statement, part, statement),
                    })
                : Reflect.get(target, key, receiver),
          }),
      ),
    ),
  );

const FLAGS: Readonly<Record<History["view"], readonly string[]>> = {
  board: [],
  column: ["--column", "todo"],
  claimed: ["--claimed"],
  archived: ["--archived"],
};

const driver = async (
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const home = mkdtempSync(join(tmpdir(), "kb-list-all-oracle-"));
  process.env.KB_HOME = home;
  const core = () => CoreLiveWith().pipe(Layer.provide(BunServices.layer));
  const other = ManagedRuntime.make(
    Layer.mergeAll(core(), Logger.layer([])) as Layer.Layer<
      Boards | Tickets | Claims
    >,
  );
  const make = (call: Call): Run<unknown> =>
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      switch (call.kind) {
        case "create":
          return yield* tickets.create({ title: "New", column: call.column });
        case "reorder column":
          return yield* (yield* Boards).reorderColumn({
            column: call.column,
            position: call.position,
          });
        case "move":
          return yield* tickets.move({ id: call.id, column: call.column });
        case "move before":
          return yield* tickets.move({
            id: call.id,
            column: call.column,
            before: call.before,
          });
        case "retitle":
          return yield* tickets.update({ id: call.id, title: "Retitled" });
        default:
          return yield* tickets[call.kind]({ id: call.id });
      }
    });
  try {
    await other.runPromise(
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const claims = yield* Claims;
        yield* (yield* Boards).create({ name: "Oracle Board" });
        for (let n = 1; n <= plan.size; n++) {
          const { id } = yield* tickets.create({
            title: `Ticket ${n}`,
            column: startColumn(n),
          });
          if (isClaimed(n)) yield* claims.claim({ id, holder: "ann" });
          if (startsArchived(plan, n)) yield* tickets.archive({ id });
        }
      }) as Effect.Effect<void, never, Boards | Tickets | Claims>,
    );
    let statement = 0;
    let made = 0;
    /** Runs before each statement of the command, and makes the changes that are due. */
    const interrupt = async () => {
      for (
        let next = plan.calls[made];
        next !== undefined && next.at <= statement;
        next = plan.calls[made]
      ) {
        made++;
        await other.runPromise(make(next.call));
      }
      statement++;
    };
    const client = interrupted(Effect.promise(interrupt)).pipe(
      Layer.provideMerge(KanbanClient.local.pipe(Layer.provideMerge(core()))),
    ) as Layer.Layer<KanbanClient>;
    let stdout = "";
    let stderr = "";
    const exit = await run(
      ["ticket", "list", "--all", "--json", ...FLAGS[plan.view]],
      {
        stdout: (text) => {
          stdout += text;
        },
        stderr: (text) => {
          stderr += text;
        },
        tty: false,
        stdin: { read: () => null },
        env: { HOME: home, KB_HOME: home },
        client,
      },
    );
    // The exit code comes with what the command said about it.
    observe("exit", exit === 0 ? 0 : `${exit}: ${stderr}`);
    if (exit !== 0) return;
    const rows = (JSON.parse(stdout) as Row[]).map(
      ({ id, title, column, holder }) => ({ id, title, column, holder }),
    );
    observe("rows", rows);
    observe("made", made);
  } catch (error) {
    observe("crash", String(error));
  } finally {
    await other.dispose();
    rmSync(home, { recursive: true, force: true });
  }
};

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "one moment";

const reached = (plan: Plan, trace: Trace): string[] => {
  const made = Number(seen(trace, "made") ?? 0);
  return [
    `${plan.size} tickets`,
    plan.view,
    ...(made > 0 ? ["changed while it reads"] : []),
    ...new Set(plan.calls.slice(0, made).map(({ call }) => call.kind)),
  ];
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const rowsOf = (rows: readonly Row[]) =>
  rows.map(({ id, title, column, holder }) => ({ id, title, column, holder }));

/** A change of this kind before each of the first statements. */
const steady = (
  kind: Change["kind"],
  size: History["size"] = 275,
  view: History["view"] = "board",
): History => ({
  size,
  view,
  // By turns from the bottom of the board to the top, and back.
  changes: Array.from({ length: 24 }, (_, i) => {
    const active = Math.ceil((size * (view === "archived" ? 1 : 4)) / 5);
    const [top, bottom] = [i % active, active - 1 - (i % active)];
    return i % 2 === 0
      ? { kind, at: i, ticket: bottom, target: top }
      : { kind, at: i, ticket: top, target: bottom };
  }),
});

const QUIET: History = { size: 75, view: "board", changes: [] };

oracleProperty({
  id: "list-all-one-moment",
  owns: ["src/core/query.ts#listAll", "src/core/query.ts#read"],
  law: {
    statement:
      "For every `kb ticket list --all`, the answer is the board as it was at one single moment.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-24. PRD FR22a.",
    limits:
      "Which moment it was is free. --all with --cursor, and the two lists that kb board delete looks at, are not covered. What a filter means is owned by list.oracle.ts.",
  },
  histories: {
    arbitrary: fc.record<History>({
      size: fc.constantFrom(...SIZES),
      view: fc.constantFrom(...VIEWS),
      changes: fc.array(
        fc.record<Change>({
          kind: fc.constantFrom(...KINDS),
          at: fc.nat({ max: 40 }),
          ticket: fc.nat({ max: 700 }),
          target: fc.nat({ max: 700 }),
        }),
        { maxLength: 24 },
      ),
    }),
    runs: 25,
    fixedSeeds: [83],
    states: [
      ...SIZES.map((size) => `${size} tickets`),
      ...VIEWS,
      ...KINDS,
      "changed while it reads",
    ],
    constructed: [
      ...KINDS.map((kind) => ({
        name: `${kind}, again and again`,
        enters: [kind, "changed while it reads"],
        build: (): History => steady(kind),
      })),
      ...VIEWS.map((view) => ({
        name: `${view}, more than the largest page`,
        enters: ["275 tickets", view],
        build: (): History =>
          steady(view === "archived" ? "archive" : "move before", 275, view),
      })),
      {
        name: "a little more than one page",
        enters: ["75 tickets"],
        build: (): History => steady("move", 75),
      },
      {
        name: "a small board",
        enters: ["4 tickets"],
        build: (): History => steady("move", 4),
      },
    ],
    bases: 1,
    fixed: [{ name: "nothing changes", history: QUIET }],
  },
  resolve,
  model: (plan) => plan.moments,
  reached,
  driver,
  check: (_plan, trace, moments) => {
    const broken =
      differs("crash", LAW, seen(trace, "crash"), undefined) ??
      differs("exit", LAW, seen(trace, "exit"), 0);
    if (broken) return broken;
    const rows = seen(trace, "rows");
    // Changes that came after the last statement were never made.
    const possible = moments
      .slice(0, Number(seen(trace, "made")) + 1)
      .map(rowsOf);
    return possible.some((moment) => same(rows, moment))
      ? pass
      : (differs("rows", LAW, rows, possible[0]) ?? pass);
  },
  calibrations: [
    {
      name: "one ticket is missing",
      law: LAW,
      history: { fixed: "nothing changes" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "rows"
            ? { ...o, value: (o.value as Row[]).slice(0, -1) }
            : o,
        ),
    },
    {
      name: "one ticket is listed twice",
      law: LAW,
      history: { fixed: "nothing changes" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "rows"
            ? { ...o, value: [...(o.value as Row[]), (o.value as Row[])[0]] }
            : o,
        ),
    },
  ],
});
