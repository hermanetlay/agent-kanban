/**
 * This oracle owns one promise about a store that nobody has used yet: the
 * first commands may come at the same moment. It owns the startup in
 * `src/core/store.ts`: `StoreLiveWith` and the two functions it uses.
 *
 * ```sh
 * # three agents, a new store, the same moment
 * kb board create "Alpha Board"   # → AB1
 * kb board create "alpha board"   # → board_exists (or AB1, and the first one is refused)
 * kb board list                   # → no boards, or the board that was made
 * ```
 *
 * Is a store new when its file does not exist? A second process can find the
 * file before its tables are there, and a process that is killed in between
 * leaves such a file for good. So the file says nothing. What is in it does: a
 * file with no tables is a new store, and its tables appear all at once, made
 * by one process while the others wait.
 *
 * First at once: for every set of first commands made at the same moment on a
 * new store, the results and the store are what some one-by-one order would
 * give. Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23,
 * which replaces OQ-56 of 2026-12-20; RFC-0002 §6.
 *
 * The model is a store of boards and tickets. It plays the commands in every
 * order that keeps each process's own commands in sequence, and collects each
 * pair of results and store that can come out. A board ID is the initials of
 * the name and a count for those initials; a ticket goes to the only board.
 * The driver starts real processes on one store folder, which is missing, or
 * empty, or holds a file without tables. It lets them go together, and each
 * opens the store only then. They stay a moment in each step of the startup and
 * before each statement, so that the others get in the way. Afterwards the test
 * itself reads the boards and tickets. What happened must be one of the outcomes
 * of the model. The driver looks that up, because the order that wins differs
 * from run to run and a trace may not.
 *
 * Limits: which order wins depends on the machine, so a run that fails may pass
 * when it is repeated. A process is never killed here; the files that a kill
 * leaves are made directly. A store that stays busy for more than two seconds
 * answers `db_busy`, which these short runs never reach. Files of other
 * programs, older or newer stores and corrupt files are not new stores and are
 * not covered.
 */
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer, Logger } from "effect";
import fc from "fast-check";
import { Boards } from "../../src/core/boards.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { Query } from "../../src/core/query.ts";
import { type Run, seen, type Trace } from "./world.ts";

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

/**
 * Names with their initials. The first two are one name to the store, and the
 * third shares its initials with them.
 */
const INITIALS = {
  "Alpha Board": "AB",
  "ALPHA BOARD": "AB",
  "Another Board": "AB",
  "Beta Case": "BC",
} as const;
type Name = keyof typeof INITIALS;
const NAMES = Object.keys(INITIALS) as Name[];

const KINDS = ["board", "boards", "ticket"] as const;

export interface FirstCommand {
  readonly kind: (typeof KINDS)[number];
  /** The name of the new board; other commands ignore it. */
  readonly name: Name;
}

/** How the store folder is before anybody uses it. */
const STARTS = [
  "no folder",
  "empty folder",
  // What a process leaves that is killed after it made the file.
  "empty file",
  "file without tables",
] as const;

interface History {
  readonly start: (typeof STARTS)[number];
  /** The commands of each process. */
  readonly processes: readonly (readonly FirstCommand[])[];
}

const MOST = 4;

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

interface Store {
  /** `ID name`, sorted. */
  readonly boards: readonly string[];
  /** Ticket IDs, sorted. */
  readonly tickets: readonly string[];
}

const no = (code: string) => `refused: ${code}`;

/** One command, on a store where nothing else happens. */
const play = (store: Store, c: FirstCommand): readonly [unknown, Store] => {
  switch (c.kind) {
    case "board": {
      const names = store.boards.map((b) => b.slice(b.indexOf(" ") + 1));
      if (names.some((n) => n.toLowerCase() === c.name.toLowerCase()))
        return [no("board_exists"), store];
      const initials = INITIALS[c.name];
      const count = store.boards.filter((b) => b.startsWith(initials)).length;
      const id = `${initials}${count + 1}`;
      return [
        id,
        { ...store, boards: [...store.boards, `${id} ${c.name}`].sort() },
      ];
    }
    case "boards":
      return [store.boards, store];
    case "ticket": {
      const [only, ...more] = store.boards;
      if (only === undefined) return [no("board_not_found"), store];
      if (more.length) return [no("board_required"), store];
      const id = `${only.split(" ")[0]}-${store.tickets.length + 1}`;
      return [id, { ...store, tickets: [...store.tickets, id].sort() }];
    }
  }
};

interface Outcome {
  readonly answers: readonly (readonly unknown[])[];
  readonly store: Store;
}

const EMPTY: Store = { boards: [], tickets: [] };

/** Every outcome of playing the commands one by one, as text. */
const model = ({ processes }: History): ReadonlySet<string> => {
  const outcomes = new Set<string>();
  const visited = new Set<string>();
  const walk = (outcome: Outcome): void => {
    const text = JSON.stringify(outcome);
    if (visited.has(text)) return;
    visited.add(text);
    let finished = true;
    for (const [i, commands] of processes.entries()) {
      const next = commands[outcome.answers[i]?.length ?? 0];
      if (next === undefined) continue;
      finished = false;
      const [answer, store] = play(outcome.store, next);
      walk({
        answers: outcome.answers.map((a, j) => (i === j ? [...a, answer] : a)),
        store,
      });
    }
    if (finished) outcomes.add(text);
  };
  walk({ answers: processes.map(() => []), store: EMPTY });
  return outcomes;
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

type Worker = ReturnType<typeof startWorker>;

const startWorker = () => {
  let heard: (message: unknown) => void = () => {};
  const next = () =>
    new Promise<unknown>((resolve) => {
      heard = resolve;
    });
  const up = next();
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dirname, "new-store.worker.ts")],
    {
      ipc: (message) => heard(message),
      onExit: (_child, code) => heard(`exit ${code}`),
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        HOME: "/nonexistent/kb-oracle",
        KB_HOME: "/nonexistent/kb-oracle",
        XDG_CONFIG_HOME: "/nonexistent/kb-oracle",
      },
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

/** The store afterwards, in the shape of the model. */
const look: Run<Store> = Effect.gen(function* () {
  const boards = yield* (yield* Boards).list();
  const query = yield* Query;
  const tickets: string[] = [];
  for (const { id } of boards)
    for (const t of (yield* query.list({ board: id, limit: 200 })).tickets)
      tickets.push(t.id);
  return {
    boards: boards.map((b) => `${b.id} ${b.name}`).sort(),
    tickets: tickets.sort(),
  };
});

const onStore = <A>(home: string, body: Run<A>): Promise<A> => {
  process.env.KB_HOME = home;
  return Effect.runPromise(
    Effect.scoped(
      Effect.provide(body, Layer.mergeAll(CoreLiveWith(), Logger.layer([]))),
    ) as Effect.Effect<A>,
  );
};

const prepare = (home: string, start: History["start"]): void => {
  if (start === "no folder") return;
  mkdirSync(home);
  if (start === "empty folder") return;
  const file = join(home, "kb.sqlite");
  if (start === "empty file") {
    writeFileSync(file, "");
    return;
  }
  const db = new Database(file);
  db.run("PRAGMA journal_mode = WAL");
  db.close();
};

/** Which order wins differs from run to run, so an outcome that fits is recorded as this. */
const FITS = "one of the orders";

const driver = async (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  workers ??= Array.from({ length: MOST }, startWorker);
  const root = mkdtempSync(join(tmpdir(), "kb-new-store-oracle-"));
  const home = join(root, "store");
  try {
    const used = workers.slice(0, history.processes.length);
    await Promise.all(used.map((w) => w.up));
    prepare(home, history.start);
    const ready = await Promise.all(
      used.map((w, i) => w.ask({ home, commands: history.processes[i] })),
    );
    if (ready.some((r) => r !== "ready")) return observe("outcome", ready);
    const at = Date.now() + 10;
    const replies = await Promise.all(used.map((w) => w.ask(at)));
    const outcome = {
      answers: replies.map((r) => (r as { answers?: unknown }).answers ?? r),
      store: await onStore(home, look).catch(
        (e: { code?: string; _tag?: string }) =>
          no(e.code ?? e._tag ?? String(e)),
      ),
    };
    observe(
      "outcome",
      model(history).has(JSON.stringify(outcome)) ? FITS : outcome,
    );
  } catch (error) {
    observe("crash", String(error));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "first at once";

const command = (
  kind: FirstCommand["kind"],
  name: Name = "Alpha Board",
): FirstCommand => ({ kind, name });

const board = (name: Name) => command("board", name);

const SIZES = ["two processes", "three processes", "four processes"] as const;

const reached = ({ start, processes }: History): string[] => {
  const all = processes.flat();
  const names = all
    .filter((c) => c.kind === "board")
    .map((c) => c.name.toLowerCase());
  return [
    start,
    SIZES[processes.length - 2] as string,
    ...new Set(all.map((c) => c.kind)),
    ...(new Set(names).size < names.length ? ["one name twice"] : []),
    ...(processes.some((p) => p.length === 2) ? ["two commands"] : []),
  ];
};

oracleProperty({
  id: "new-store",
  owns: [
    "src/core/store.ts#StoreLiveWith",
    "src/core/store.ts#prepareStore",
    "src/core/store.ts#lookAtStore",
  ],
  law: {
    statement:
      "For every set of first commands made at the same moment on a new store, the results and the store are what some one-by-one order would give.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23, which replaces OQ-56 of 2026-12-20. RFC-0002 §6.",
    limits:
      "Which order wins depends on the machine, so a failure may not repeat. No process is killed; the files that a kill leaves are made directly.",
  },
  histories: {
    arbitrary: fc.record<History>({
      start: fc.constantFrom(...STARTS),
      processes: fc.array(
        fc.array(
          fc.record<FirstCommand>({
            kind: fc.constantFrom(...KINDS),
            name: fc.constantFrom(...NAMES),
          }),
          { minLength: 1, maxLength: 2 },
        ),
        { minLength: 2, maxLength: MOST },
      ),
    }),
    runs: 30,
    fixedSeeds: [56],
    states: [...STARTS, ...SIZES, ...KINDS, "one name twice", "two commands"],
    constructed: [
      ...STARTS.map((start) => ({
        name: `four processes make boards, ${start}`,
        enters: [start, "four processes", "board"],
        build: (): History => ({
          start,
          processes: NAMES.map((name) => [board(name)]),
        }),
      })),
      {
        name: "two processes make a board of one name",
        enters: ["two processes", "one name twice"],
        build: (): History => ({
          start: "no folder",
          processes: [[board("Alpha Board")], [board("ALPHA BOARD")]],
        }),
      },
      {
        name: "three processes make, list and use a board",
        enters: ["three processes", "boards", "ticket", "two commands"],
        build: (): History => ({
          start: "empty file",
          processes: [
            [board("Beta Case"), command("ticket")],
            [command("boards"), command("ticket")],
            [command("boards")],
          ],
        }),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "two boards of one name",
        history: {
          start: "no folder",
          processes: [[board("Alpha Board")], [board("Alpha Board")]],
        },
      },
      {
        name: "a board and a list",
        history: {
          start: "empty folder",
          processes: [[board("Beta Case")], [command("boards")]],
        },
      },
    ],
  },
  model,
  reached,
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
      name: "both made the board",
      law: LAW,
      history: { fixed: "two boards of one name" },
      corrupt: (trace: Trace) =>
        trace.map((o) => ({
          ...o,
          value: {
            answers: [["AB1"], ["AB2"]],
            store: {
              boards: ["AB1 Alpha Board", "AB2 Alpha Board"],
              tickets: [],
            },
          },
        })),
    },
    {
      name: "one process found no tables",
      law: LAW,
      history: { fixed: "a board and a list" },
      corrupt: (trace: Trace) =>
        trace.map((o) => ({
          ...o,
          value: {
            answers: [["BC1"], [no("schema_outdated")]],
            store: { boards: ["BC1 Beta Case"], tickets: [] },
          },
        })),
    },
  ],
});
