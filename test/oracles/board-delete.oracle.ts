/**
 * This oracle owns one promise about `kb board delete`: before it asks, you see
 * what you lose. It owns `boardDeleteText` in `src/adapters/cli/format/text.ts`
 * and `listAll` in `src/core/query.ts`.
 *
 * ```sh
 * kb board delete LP1
 * # LP1  Learning Platform
 * # 212 tickets will be deleted (37 of them archived).
 * # Claimed: LP1-4 by ann, LP1-9 by bob
 * # Delete? [y/N]
 * ```
 *
 * A deleted board does not come back. A person who sees 50 tickets and agrees
 * did not agree to lose 212, and a claim means that somebody is at work.
 *
 * Board delete: for every board delete that asks first, it shows how many
 * tickets will be deleted, archived ones included, and everyone who holds a
 * claim. Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23;
 * RFC-0005 §2.
 *
 * A history is a board with some tickets, some of them archived or claimed, next
 * to another board. The driver fills a real store and runs the real command on a
 * terminal. When the command reads the answer, the driver notes what is on the
 * screen. The model counts the tickets of the history. The answer must then do
 * what it says: `y` deletes this board only, and `n` deletes nothing.
 *
 * Limits: a ticket that is made while the question waits is not counted. The
 * driver reads the numbers and claims from the words shown above; other words
 * are free. A command with `--yes` or `--json`, or without a terminal, does not
 * ask.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer, Logger } from "effect";
import fc from "fast-check";
import { run } from "../../src/adapters/cli/index.ts";
import { Boards } from "../../src/core/boards.ts";
import { Claims } from "../../src/core/claims.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { Tickets } from "../../src/core/tickets.ts";
import { type Run, seen, type Trace } from "./world.ts";

interface Ticket {
  readonly archived: boolean;
  readonly holder: "ann" | "bob" | null;
}

interface History {
  readonly tickets: readonly Ticket[];
  /** This many more tickets, that nobody holds. */
  readonly plain: 0 | 60 | 205;
  readonly plainArchived: boolean;
  readonly agrees: boolean;
}

const BOARD = { id: "LP1", name: "Learning Platform" };
const OTHER = { id: "MA1", name: "Mobile App" };

const all = (h: History): Ticket[] => [
  ...h.tickets,
  ...Array.from({ length: h.plain }, () => ({
    archived: h.plainArchived,
    holder: null,
  })),
];

const model = (h: History) => {
  const tickets = all(h);
  return {
    shown: {
      board: true,
      tickets: `${tickets.length} ${tickets.length === 1 ? "ticket" : "tickets"}`,
      // Nothing is said about archived tickets or claims when there are none.
      archived: tickets.filter((t) => t.archived).length || null,
      claimed: tickets.some((t) => t.holder !== null),
      claims: tickets.flatMap((t, i) =>
        t.holder === null ? [] : [`${BOARD.id}-${i + 1} by ${t.holder}`],
      ),
    },
    left: h.agrees ? [OTHER] : [BOARD, OTHER],
  };
};

const fill = (h: History): Run<void> =>
  Effect.gen(function* () {
    const boards = yield* Boards;
    const tickets = yield* Tickets;
    const claims = yield* Claims;
    yield* boards.create(BOARD);
    yield* boards.create(OTHER);
    const other = yield* tickets.create({ board: OTHER.id, title: "Other" });
    yield* claims.claim({ id: other.id, holder: "cat" });
    for (const { archived, holder } of all(h)) {
      const { id } = yield* tickets.create({ board: BOARD.id, title: "x" });
      if (holder !== null) yield* claims.claim({ id, holder });
      if (archived) yield* tickets.archive({ id });
    }
  });

/** The numbers and claims on the screen. */
const read = (screen: string) => {
  const archived = /(\d+) of them archived/.exec(screen)?.[1];
  return {
    board: screen.includes(BOARD.id) && screen.includes(BOARD.name),
    tickets: /(\d+ tickets?) will be deleted/.exec(screen)?.[1],
    archived: archived === undefined ? null : Number(archived),
    claimed: screen.includes("Claimed"),
    claims: screen.match(/\b[A-Z]+\d+-\d+ by \w+/g) ?? [],
  };
};

const driver = async (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const home = mkdtempSync(join(tmpdir(), "kb-board-delete-oracle-"));
  const onStore = <A>(body: Run<A>): Promise<A> => {
    process.env.KB_HOME = home;
    return Effect.runPromise(
      Effect.scoped(
        Effect.provide(body, Layer.mergeAll(CoreLiveWith(), Logger.layer([]))),
      ) as Effect.Effect<A>,
    );
  };
  try {
    await onStore(fill(history));
    let screen = "";
    let asked: string | null = null;
    const exit = await run(["board", "delete", BOARD.id.toLowerCase()], {
      stdout: (text) => {
        screen += text;
      },
      stderr: () => {},
      tty: true,
      stdin: {
        read: () => {
          asked ??= screen;
          return history.agrees ? "y\n" : "n\n";
        },
      },
      env: { HOME: home, KB_HOME: home },
    });
    observe("exit", exit);
    observe("shown", asked === null ? "no question" : read(asked));
    observe(
      "left",
      await onStore(Effect.flatMap(Boards, (boards) => boards.list())),
    );
  } catch (error) {
    observe("crash", String(error));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
};

const LAW = "board delete";

const ticket = (choice: Partial<Ticket> = {}): Ticket => ({
  archived: false,
  holder: null,
  ...choice,
});

const SMALL: History = {
  tickets: [
    ticket({ holder: "ann" }),
    ticket({ archived: true, holder: "bob" }),
    ticket({ archived: true }),
    ticket(),
  ],
  plain: 0,
  plainArchived: false,
  agrees: false,
};

const reached = (h: History): string[] => {
  const tickets = all(h);
  const archived = tickets.filter((t) => t.archived).length;
  return [
    h.agrees ? "agreed" : "not agreed",
    ...(tickets.length === 0 ? ["no tickets"] : []),
    ...(archived ? ["archived tickets"] : []),
    ...(tickets.some((t) => t.archived && t.holder) ? ["archived claim"] : []),
    ...(tickets.length - archived > 200 ? ["many active"] : []),
    ...(archived > 200 ? ["many archived"] : []),
  ];
};

oracleProperty({
  id: "board-delete-shows-all",
  owns: [
    "src/adapters/cli/format/text.ts#boardDeleteText",
    "src/core/query.ts#listAll",
  ],
  law: {
    statement:
      "For every board delete that asks first, it shows how many tickets will be deleted, archived ones included, and everyone who holds a claim.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. RFC-0005 §2.",
    limits:
      "A ticket that is made while the question waits is not counted. Only the numbers, the claims, and the board's ID and name are compared, not the other words.",
  },
  histories: {
    arbitrary: fc.record<History>({
      tickets: fc.array(
        fc.record<Ticket>({
          archived: fc.boolean(),
          holder: fc.constantFrom("ann", "bob", null),
        }),
        { maxLength: 12 },
      ),
      plain: fc.constantFrom(0, 0, 0, 0, 60, 205),
      plainArchived: fc.boolean(),
      agrees: fc.boolean(),
    }),
    runs: 15,
    fixedSeeds: [101],
    states: [
      "agreed",
      "not agreed",
      "no tickets",
      "archived tickets",
      "archived claim",
      "many active",
      "many archived",
    ],
    constructed: [
      {
        name: "an empty board",
        enters: ["no tickets", "agreed"],
        build: (): History => ({ ...SMALL, tickets: [], agrees: true }),
      },
      {
        name: "claims on active and archived tickets",
        enters: ["archived claim", "archived tickets", "not agreed"],
        build: (): History => SMALL,
      },
      {
        name: "one ticket",
        enters: ["agreed"],
        build: (): History => ({
          ...SMALL,
          tickets: [ticket()],
          agrees: true,
        }),
      },
      ...[false, true].map((plainArchived) => ({
        name: `more than one page, ${plainArchived ? "archived" : "active"}`,
        enters: [plainArchived ? "many archived" : "many active"],
        build: (): History => ({ ...SMALL, plain: 205, plainArchived }),
      })),
    ],
    bases: 1,
    fixed: [{ name: "a small board", history: SMALL }],
  },
  model,
  reached,
  driver,
  check: (_history, trace, owed) =>
    differs("crash", LAW, seen(trace, "crash"), undefined) ??
    differs("exit", LAW, seen(trace, "exit"), 0) ??
    differs("shown", LAW, seen(trace, "shown"), owed.shown) ??
    differs("left", LAW, seen(trace, "left"), owed.left) ??
    pass,
  calibrations: [
    {
      name: "archived tickets are not counted",
      law: LAW,
      history: { fixed: "a small board" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "shown"
            ? { ...o, value: { ...(o.value as object), tickets: "2 tickets" } }
            : o,
        ),
    },
    {
      name: "a claim is left out",
      law: LAW,
      history: { fixed: "a small board" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "shown"
            ? {
                ...o,
                value: { ...(o.value as object), claims: ["LP1-1 by ann"] },
              }
            : o,
        ),
    },
  ],
});
