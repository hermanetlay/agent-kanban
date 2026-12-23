/**
 * This oracle owns one promise about creating a ticket from a file: `before` and
 * `after` put it where they say. It owns `createFromMarkdown`, `createInTx` and
 * `resolveNeighbour` in `src/core/tickets.ts`.
 *
 * ```ts
 * createFromMarkdown({ text: "---\ntitle: New\ncolumn: todo\n---\n", after: "OB1-4" }) // → directly below OB1-4 in `todo`
 * createFromMarkdown({ text: "# New", before: "OB1-4" }) // → invalid_input: OB1-4 is not in the first column
 * ```
 *
 * The file has no place for a position, so the caller gives it. A ticket that
 * lands somewhere else is worked on in the wrong order, and nobody is told.
 *
 * Placed from a file: for every ticket created from a file with `--before` or
 * `--after`, it lands directly above or below that ticket, in the column the
 * file names, or the command is refused and nothing is created. Authority:
 * Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR8 and FR12b.
 *
 * The model keeps each column as a plain list of tickets, without ranks: the new
 * ticket goes into the list next to its neighbour. The driver makes the calls
 * with the real services, and after each one lists the whole board, archived
 * tickets included, so a refused call that left something behind is seen.
 *
 * Limits: when a call breaks two rules, either error is right. That the command
 * line passes the two flags on is owned by `cli.oracle.ts`, and the rest of the
 * file by `markdown.oracle.ts`. With neither flag the ticket goes to the top.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect } from "effect";
import fc from "fast-check";
import { Query } from "../../src/core/query.ts";
import { Tickets } from "../../src/core/tickets.ts";
import {
  BOARDS,
  pick,
  type Refusal,
  type Run,
  seen,
  type Trace,
  world,
} from "./world.ts";

const COLUMNS = ["backlog", "todo"] as const;
const NOWHERE = "nowhere";

/** Which ticket is named: one in the column, or one that cannot be used. */
const NEIGHBOURS = [
  "in the column",
  "in another column",
  "archived",
  "on another board",
  "missing",
  "not an ID",
] as const;
type Neighbour = (typeof NEIGHBOURS)[number];

interface Near {
  readonly kind: Neighbour;
  readonly ticket: number;
  readonly lower: boolean;
}

interface Create {
  /** Null leaves the column out of the file. */
  readonly column: "backlog" | "todo" | "nowhere" | null;
  readonly before: Near | null;
  readonly after: Near | null;
  /** The file is only a `# Title` line. It then has no column. */
  readonly heading: boolean;
}

/** Tickets are numbers, in the order they were made: 0 and 2 start in `backlog`. */
const START = { backlog: [2, 0], todo: [3, 1] } as const;
const ARCHIVED = [4, 5] as const;
const FIRST_NEW = 6;

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

type Board = Readonly<Record<"backlog" | "todo", readonly number[]>>;

type Ref = number | "other board" | "missing" | "not an ID";

interface Step {
  readonly column: Create["column"];
  readonly heading: boolean;
  readonly before: { readonly ref: Ref; readonly lower: boolean } | null;
  readonly after: { readonly ref: Ref; readonly lower: boolean } | null;
  /** The errors that fit; none means the call works. */
  readonly errors: readonly string[];
  readonly board: Board;
  readonly state: string;
}

const model = (history: readonly Create[]): Step[] => {
  let board: Board = START;
  let next = FIRST_NEW;
  return history.map(({ column: named, before, after, heading }) => {
    const written = heading ? null : named;
    const column = written ?? "backlog";
    const errors: string[] = [];
    const home = column === NOWHERE ? "backlog" : column;
    if (column === NOWHERE) errors.push("column_not_found");
    if (before && after) errors.push("invalid_input");
    const refOf = ({ kind, ticket }: Near): Ref => {
      const other = home === "backlog" ? "todo" : "backlog";
      switch (kind) {
        case "in the column":
          return pick(board[home], ticket);
        case "in another column":
          return pick(board[other], ticket);
        case "archived":
          return pick(ARCHIVED, ticket);
        case "on another board":
          return "other board";
        default:
          return kind;
      }
    };
    const named_ = [before, after].map(
      (near) => near && { ref: refOf(near), lower: near.lower },
    );
    for (const near of [before, after]) {
      if (near === null || near.kind === "in the column") continue;
      errors.push(
        near.kind === "missing" ? "ticket_not_found" : "invalid_input",
      );
    }
    const near = before ?? after;
    if (errors.length === 0) {
      const list = [...board[home]];
      const at = near === null ? 0 : list.indexOf(refOf(near) as number);
      list.splice(after ? at + 1 : at, 0, next++);
      board = { ...board, [home]: list };
    }
    return {
      column: written,
      heading,
      before: named_[0] ?? null,
      after: named_[1] ?? null,
      errors,
      board,
      state:
        before && after
          ? "both"
          : column === NOWHERE
            ? "no such column"
            : near === null
              ? "neither"
              : `${before ? "before" : "after"} a ticket: ${near.kind}`,
    };
  });
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

const driver = (
  history: readonly Create[],
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      const query = yield* Query;
      const ids: string[] = [];
      const make = (column: string, board: string = BOARDS[0]) =>
        Effect.map(tickets.create({ board, title: "x", column }), (t) => t.id);
      for (const column of [...COLUMNS, ...COLUMNS, ...COLUMNS])
        ids.push(yield* make(column));
      for (const ticket of ARCHIVED)
        yield* tickets.archive({ id: ids[ticket] as string });
      const elsewhere = yield* make("backlog", BOARDS[1]);

      const idOf = ({ ref, lower }: NonNullable<Step["before"]>): string => {
        const id =
          typeof ref === "number"
            ? (ids[ref] as string)
            : ref === "other board"
              ? elsewhere
              : ref === "missing"
                ? `${BOARDS[0]}-999`
                : "OB1";
        return lower ? id.toLowerCase() : id;
      };
      const listed = (archived: boolean): Run<Record<string, number[]>> =>
        Effect.map(
          query.list({ board: BOARDS[0], limit: 200, archived }),
          (page) => {
            const board: Record<string, number[]> = { backlog: [], todo: [] };
            for (const t of page.tickets)
              board[t.column]?.push(ids.indexOf(t.id));
            return board;
          },
        );

      for (const [i, step] of model(history).entries()) {
        const { column, heading, before, after } = step;
        const text = heading
          ? "# From a file\n"
          : `---\ntitle: From a file\n${column === null ? "" : `column: ${column}\n`}---\n`;
        const answer = yield* Effect.match(
          tickets.createFromMarkdown({
            board: BOARDS[0],
            text,
            ...(before === null ? {} : { before: idOf(before) }),
            ...(after === null ? {} : { after: idOf(after) }),
          }),
          {
            onSuccess: ({ ticket }) => {
              ids.push(ticket.id);
              return "ok";
            },
            onFailure: (e: Refusal) => e.code ?? e._tag,
          },
        );
        observe(`answer-${i}`, answer);
        observe(`board-${i}`, yield* listed(false));
        observe(`archived-${i}`, yield* listed(true));
      }
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "placed from a file";

const near = (kind: Neighbour, ticket = 0, lower = false): Near => ({
  kind,
  ticket,
  lower,
});

const create = (choice: Partial<Create>): Create => ({
  column: null,
  before: null,
  after: null,
  heading: false,
  ...choice,
});

const SIDES = ["before", "after"] as const;

const nearArb = fc.option(
  fc.record<Near>({
    kind: fc.constantFrom<Neighbour[]>(
      "in the column",
      "in the column",
      "in the column",
      "in the column",
      ...NEIGHBOURS,
    ),
    ticket: fc.nat({ max: 12 }),
    lower: fc.boolean(),
  }),
);

oracleProperty({
  id: "from-file-placement",
  owns: [
    "src/core/tickets.ts#createFromMarkdown",
    "src/core/tickets.ts#createInTx",
    "src/core/tickets.ts#resolveNeighbour",
  ],
  law: {
    statement:
      "For every ticket created from a file with `--before` or `--after`, it lands directly above or below that ticket, in the column the file names, or the command is refused and nothing is created.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR8, FR12b.",
    limits:
      "When a call breaks two rules, either error is right. That the command line passes the flags on is owned by cli.oracle.ts.",
  },
  histories: {
    arbitrary: fc.array(
      fc.record<Create>({
        column: fc.constantFrom<Create["column"][]>(
          null,
          "backlog",
          "todo",
          "todo",
          "nowhere",
        ),
        before: nearArb,
        after: nearArb,
        heading: fc.boolean(),
      }),
      { maxLength: 10 },
    ),
    runs: 100,
    fixedSeeds: [61],
    states: [
      "neither",
      "both",
      "no such column",
      ...SIDES.flatMap((side) =>
        NEIGHBOURS.map((kind) => `${side} a ticket: ${kind}`),
      ),
    ],
    constructed: [
      ...SIDES.flatMap((side) => [
        {
          name: `${side} each ticket of each column`,
          enters: [`${side} a ticket: in the column`],
          build: (): Create[] =>
            [null, "backlog", "todo"].flatMap((column) =>
              [0, 1, 2].map((ticket) =>
                create({
                  column: column as Create["column"],
                  [side]: near("in the column", ticket, ticket === 1),
                }),
              ),
            ),
        },
        ...NEIGHBOURS.slice(1).map((kind) => ({
          name: `${side} a ticket: ${kind}`,
          enters: [`${side} a ticket: ${kind}`],
          build: (): Create[] => [
            create({ column: "todo", [side]: near(kind) }),
            create({ heading: true, [side]: near(kind) }),
          ],
        })),
      ]),
      {
        name: "both, neither, and a column that is not there",
        enters: ["both", "neither", "no such column"],
        build: (): Create[] => [
          create({
            before: near("in the column", 0),
            after: near("in the column", 1),
          }),
          create({}),
          create({ column: "nowhere", before: near("in the column") }),
        ],
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "below the first ticket",
        history: [create({ after: near("in the column") })],
      },
    ],
  },
  model,
  reached: (history) => [...new Set(model(history).map((s) => s.state))],
  driver,
  check: (_history, trace, steps) => {
    const crash = differs("crash", LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, { errors, board }] of steps.entries()) {
      const answer = seen(trace, `answer-${i}`);
      const wrong =
        differs(
          `answer-${i}`,
          LAW,
          answer,
          errors.find((e) => e === answer) ?? errors[0] ?? "ok",
        ) ??
        differs(`board-${i}`, LAW, seen(trace, `board-${i}`), board) ??
        differs(`archived-${i}`, LAW, seen(trace, `archived-${i}`), {
          backlog: [ARCHIVED[0]],
          todo: [ARCHIVED[1]],
        });
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the ticket is at the top",
      law: LAW,
      history: { fixed: "below the first ticket" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "board-0"
            ? { ...o, value: { ...START, backlog: [FIRST_NEW, 2, 0] } }
            : o,
        ),
    },
  ],
});
