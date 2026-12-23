/**
 * This oracle owns one promise about the columns of a board: they are the
 * columns that people asked for, in the order they asked for. It owns
 * `addColumn`, `renameColumn`, `removeColumn`, `reorderColumn`,
 * `setColumnFlags` and `listColumns` in `src/core/boards.ts`, and
 * `columnIdFromName` in `src/core/ids.ts`.
 *
 * ```ts
 * addColumn({ name: "QA", position: 1 }) // → backlog, qa, todo, in-progress, review, done
 * renameColumn({ column: "qa", name: "Checks" }) // → its ID is still `qa`
 * reorderColumn({ column: "qa", after: "review" }) // → backlog, todo, in-progress, review, qa, done
 * removeColumn({ column: "qa", move_to: "done" }) // → its tickets are in `done`
 * ```
 *
 * Agents name a column by its ID in every move. A column that takes another
 * place breaks the board order that the next ticket is picked by, and a column
 * that changes its ID makes every stored instruction fail.
 *
 * Columns: for every sequence of column changes, the board has the columns those
 * calls imply, in that order, and a column never changes its ID. Authority:
 * Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR5a and FR5b;
 * RFC-0002 §3; OQ-7, OQ-8, OQ-39 and OQ-54 for the refusals.
 *
 * The model is a list of columns: a call puts one in, takes one out, or puts one
 * in another place. The ID of each new name is written down next to the name,
 * so the model does not compute it. After every call the driver lists the
 * columns of both boards, opens the ticket if there is one, and compares what
 * the call returned.
 *
 * Limits: when a call breaks two rules, either error is right. Renaming a column
 * to a name whose ID belongs to another column is not generated: no document
 * says whether that is allowed. Neither are names with spaces around them.
 * Where tickets land in a column is owned by `ranks.oracle.ts`, and what happens
 * to their claims by `claims.oracle.ts`.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect } from "effect";
import fc from "fast-check";
import { Boards } from "../../src/core/boards.ts";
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

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

/** Names people give, and the ID a new column gets from each. */
const ID_OF: Readonly<Record<string, string>> = {
  Backlog: "backlog",
  TODO: "todo",
  "To-Do": "to-do",
  "To Do": "to-do",
  QA: "qa",
  qa: "qa",
  "Ready!": "ready",
  "(2) Checks & more": "2-checks-more",
  "": "",
  "!!!": "",
};
const NAMES = Object.keys(ID_OF);

const KINDS = ["add", "rename", "remove", "place", "beside", "flag"] as const;

/** Numbers pick a column that exists, or `nowhere` (`pick % (length + 1)`). */
interface Op {
  readonly kind: (typeof KINDS)[number];
  readonly column: number;
  readonly other: number;
  readonly name: string;
  /** From one before the first place to one after the last. Null leaves it out. */
  readonly position: number | null;
  readonly flag: boolean | null;
}

interface History {
  /** The column of the ticket, and whether it is archived. Null is no ticket. */
  readonly ticket: {
    readonly column: number;
    readonly archived: boolean;
  } | null;
  readonly ops: readonly Op[];
}

type Call =
  | {
      readonly kind: "add";
      readonly name: string;
      readonly position: number | null;
      readonly flag: boolean | null;
    }
  | { readonly kind: "rename"; readonly column: string; readonly name: string }
  | {
      readonly kind: "remove";
      readonly column: string;
      readonly to: string | null;
    }
  | {
      readonly kind: "place";
      readonly column: string;
      readonly position: number | null;
    }
  | {
      readonly kind: "beside";
      readonly column: string;
      readonly side: "before" | "after";
      readonly other: string;
    }
  | {
      readonly kind: "flag";
      readonly column: string;
      readonly flag: boolean | null;
    };

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

type Column = readonly [id: string, name: string, autoRelease: boolean];

const DEFAULTS: readonly Column[] = [
  ["backlog", "Backlog", false],
  ["todo", "Todo", false],
  ["in-progress", "In Progress", false],
  ["review", "Review", false],
  ["done", "Done", true],
];

const NOWHERE = "nowhere";

interface Step {
  readonly call: Call | null;
  /** The errors that fit; none means the call works. */
  readonly errors: readonly string[];
  readonly columns: readonly Column[];
  /** The column of the ticket, if there is one. */
  readonly ticket: string | null;
  /** What a call that works returns. */
  readonly returned: unknown;
  readonly state: string | null;
}

const insert = (columns: readonly Column[], at: number, column: Column) => [
  ...columns.slice(0, at),
  column,
  ...columns.slice(at),
];

const model = ({ ticket: start, ops }: History): Step[] => {
  let columns = DEFAULTS;
  let ticket = start && pick(DEFAULTS, start.column)[0];
  const steps: Step[] = [
    {
      call: null,
      errors: [],
      columns,
      ticket,
      returned: null,
      state: null,
    },
  ];
  for (const op of ops) {
    const ids = [...columns.map(([id]) => id), NOWHERE];
    const id = pick(ids, op.column);
    const other = pick(ids, op.other);
    const target = columns.find((c) => c[0] === id);
    const rest = columns.filter((c) => c !== target);
    const errors: string[] = [];
    let call: Call;
    let next = columns;
    let home = ticket;
    let returned: unknown = null;
    if (op.kind !== "add" && target === undefined)
      errors.push("column_not_found");
    const same = (name: string) => (c: Column) =>
      c[1].toLowerCase() === name.toLowerCase();
    const place = (limit: number) =>
      op.position === null
        ? null
        : pick([...Array(limit + 3).keys()], op.position + 1) - 1;
    switch (op.kind) {
      case "add": {
        const { name, flag } = op;
        const newId = ID_OF[name] as string;
        const position = place(columns.length);
        call = { kind: "add", name, position, flag };
        if (newId === "") errors.push("invalid_input");
        else if (columns.some((c) => c[0] === newId || same(name)(c)))
          errors.push("column_exists");
        if (position !== null && (position < 0 || position > columns.length))
          errors.push("invalid_input");
        const added: Column = [newId, name, flag === true];
        next = insert(columns, position ?? columns.length, added);
        returned = added;
        break;
      }
      case "rename": {
        const { name } = op;
        call = { kind: "rename", column: id, name };
        if (ID_OF[name] === "") errors.push("invalid_input");
        else if (rest.some(same(name))) errors.push("column_exists");
        else if (rest.some((c) => c[0] === ID_OF[name])) continue;
        next = columns.map((c) => (c === target ? [c[0], name, c[2]] : c));
        returned = { id, name };
        break;
      }
      case "remove": {
        const to = op.flag === null ? null : other;
        call = { kind: "remove", column: id, to };
        if (target && rest.length === 0) errors.push("invalid_input");
        if (to !== null && to === id) errors.push("invalid_input");
        else if (to === NOWHERE) errors.push("column_not_found");
        if (to === null && ticket === id) errors.push("column_not_empty");
        next = rest;
        const moved = to !== null && ticket === id;
        if (moved) home = to;
        returned = { column: id, moved: moved ? 1 : 0 };
        break;
      }
      case "place": {
        const position = place(columns.length - 1);
        call = { kind: "place", column: id, position };
        if (position === null || position < 0 || position >= columns.length)
          errors.push("invalid_input");
        if (target) next = insert(rest, position ?? 0, target);
        returned = next;
        break;
      }
      case "beside": {
        const side = op.flag === true ? "before" : "after";
        call = { kind: "beside", column: id, side, other };
        if (other === id) errors.push("invalid_input");
        else if (other === NOWHERE) errors.push("column_not_found");
        const at = rest.findIndex((c) => c[0] === other);
        if (target)
          next = insert(rest, side === "before" ? at : at + 1, target);
        returned = next;
        break;
      }
      case "flag": {
        const { flag } = op;
        call = { kind: "flag", column: id, flag };
        next = columns.map((c) =>
          c === target && flag !== null ? [c[0], c[1], flag] : c,
        );
        returned = { id, flag: flag ?? target?.[2] };
        break;
      }
    }
    const state =
      errors.length > 0
        ? `${op.kind}: ${errors[0]}`
        : call.kind === "remove" && home !== ticket
          ? "remove"
          : op.kind;
    if (errors.length === 0) [columns, ticket] = [next, home];
    steps.push({ call, errors, columns, ticket, returned, state });
  }
  return steps;
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

interface Row {
  readonly id: string;
  readonly name: string;
  readonly auto_release: number;
}

const columnOf = (c: Row): Column => [c.id, c.name, c.auto_release === 1];

/** Makes a call and says what it returned, or the error code. */
const run = (call: Call): Run<unknown> =>
  Effect.gen(function* () {
    const boards = yield* Boards;
    const board = BOARDS[0];
    const answer = <A>(effect: Run<A>, onSuccess: (value: A) => unknown) =>
      Effect.match(effect, {
        onSuccess,
        onFailure: (e: Refusal): unknown => e.code ?? e._tag,
      });
    const rows = (columns: readonly Row[]) => columns.map(columnOf);
    if (call.kind === "add") {
      const { name, position, flag } = call;
      return yield* answer(
        boards.addColumn({
          board,
          name,
          ...(position === null ? {} : { position }),
          ...(flag === null ? {} : { auto_release: flag }),
        }),
        columnOf,
      );
    }
    const { column } = call;
    switch (call.kind) {
      case "rename":
        return yield* answer(
          boards.renameColumn({ board, column, name: call.name }),
          (made) => made,
        );
      case "remove":
        return yield* answer(
          boards.removeColumn({
            board,
            column,
            ...(call.to === null ? {} : { move_to: call.to }),
          }),
          (made) => made,
        );
      case "place":
        return yield* answer(
          boards.reorderColumn({
            board,
            column,
            ...(call.position === null ? {} : { position: call.position }),
          }),
          rows,
        );
      case "beside":
        return yield* answer(
          boards.reorderColumn({ board, column, [call.side]: call.other }),
          rows,
        );
      case "flag":
        return yield* answer(
          boards.setColumnFlags({
            board,
            column,
            ...(call.flag === null ? {} : { auto_release: call.flag }),
          }),
          (made) => ({ id: made.id, flag: made.auto_release === 1 }),
        );
    }
  });

const driver = (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const boards = yield* Boards;
      const tickets = yield* Tickets;
      let id: string | null = null;
      if (history.ticket !== null) {
        id = (yield* tickets.create({
          board: BOARDS[0],
          title: "A ticket",
          column: pick(DEFAULTS, history.ticket.column)[0],
        })).id;
        if (history.ticket.archived) yield* tickets.archive({ id });
      }
      for (const [i, { call }] of model(history).entries()) {
        if (call !== null) observe(`answer-${i}`, yield* run(call));
        const [changed, untouched] = [
          yield* boards.listColumns({ board: BOARDS[0] }),
          yield* boards.listColumns({ board: BOARDS[1] }),
        ].map((columns) => columns.map(columnOf));
        observe(`columns-${i}`, changed);
        observe(`other-board-${i}`, untouched);
        observe(`ticket-${i}`, id && (yield* tickets.get({ id })).column);
      }
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "columns";

const STATES = [
  ...KINDS,
  "add: invalid_input",
  "add: column_exists",
  "rename: invalid_input",
  "rename: column_exists",
  "rename: column_not_found",
  "remove: invalid_input",
  "remove: column_not_empty",
  "remove: column_not_found",
  "place: invalid_input",
  "place: column_not_found",
  "beside: invalid_input",
  "beside: column_not_found",
  "flag: column_not_found",
] as const;

const op = (kind: Op["kind"], choice: Partial<Op> = {}): Op => ({
  kind,
  column: 0,
  other: 0,
  name: "QA",
  position: null,
  flag: null,
  ...choice,
});

const story = (...ops: readonly Op[]): History => ({
  ticket: { column: 1, archived: false },
  ops,
});

/** Picks `nowhere` on a board with the five default columns. */
const NONE = 5;

oracleProperty({
  id: "columns-in-order",
  owns: [
    "src/core/boards.ts#addColumn",
    "src/core/boards.ts#renameColumn",
    "src/core/boards.ts#removeColumn",
    "src/core/boards.ts#reorderColumn",
    "src/core/boards.ts#setColumnFlags",
    "src/core/boards.ts#listColumnsMethod",
    "src/core/ids.ts#columnIdFromName",
  ],
  law: {
    statement:
      "For every sequence of column changes, the board has the columns those calls imply, in that order, and a column never changes its ID.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR5a, FR5b; RFC-0002 §3; OQ-7, OQ-8, OQ-39, OQ-54.",
    limits:
      "When a call breaks two rules, either error is right. Renaming a column to a name whose ID belongs to another column is not generated.",
  },
  histories: {
    arbitrary: fc.record<History>({
      ticket: fc.option(
        fc.record({ column: fc.nat({ max: 4 }), archived: fc.boolean() }),
      ),
      ops: fc.array(
        fc.record<Op>({
          kind: fc.constantFrom<Op["kind"][]>(...KINDS),
          column: fc.nat({ max: 8 }),
          other: fc.nat({ max: 8 }),
          name: fc.constantFrom(...NAMES),
          position: fc.option(fc.integer({ min: -1, max: 8 })),
          flag: fc.option(fc.boolean()),
        }),
        { maxLength: 12 },
      ),
    }),
    runs: 100,
    fixedSeeds: [79],
    states: [...STATES],
    constructed: [
      {
        name: "added first, in the middle and last",
        enters: ["add", "add: column_exists"],
        build: (): History =>
          story(
            op("add", { name: "QA", position: 0 }),
            op("add", { name: "Ready!", position: 3, flag: true }),
            op("add", { name: "To-Do", position: 7 }),
            op("add", { name: "(2) Checks & more" }),
            op("add", { name: "To Do" }),
            op("add", { name: "TODO" }),
            op("add", { name: "qa" }),
          ),
      },
      {
        name: "refused places and names",
        enters: ["add: invalid_input", "place: invalid_input"],
        build: (): History =>
          story(
            op("add", { position: -1 }),
            op("add", { position: 6 }),
            op("add", { name: "" }),
            op("add", { name: "!!!" }),
            op("place", { position: -1 }),
            op("place", { position: 5 }),
            op("place"),
          ),
      },
      {
        name: "renamed, and its old name used again",
        enters: [
          "rename",
          "rename: column_exists",
          "rename: invalid_input",
          "add: column_exists",
        ],
        build: (): History =>
          story(
            op("rename", { column: 1, name: "TODO" }),
            op("rename", { column: 1, name: "QA" }),
            op("rename", { column: 2, name: "qa" }),
            op("rename", { column: 2, name: "" }),
            op("rename", { column: 2, name: "!!!" }),
            op("add", { name: "TODO" }),
            op("add", { name: "QA" }),
          ),
      },
      {
        name: "to each place",
        enters: ["place"],
        build: (): History =>
          story(
            op("place", { column: 0, position: 4 }),
            op("place", { column: 4, position: 0 }),
            op("place", { column: 1, position: 3 }),
            op("place", { column: 2, position: 2 }),
          ),
      },
      {
        name: "beside each other",
        enters: ["beside", "beside: invalid_input", "beside: column_not_found"],
        build: (): History =>
          story(
            op("beside", { column: 0, other: 4, flag: true }),
            op("beside", { column: 4, other: 0, flag: true }),
            op("beside", { column: 0, other: 4 }),
            op("beside", { column: 3, other: 1 }),
            op("beside", { column: 1, other: 1 }),
            op("beside", { column: 1, other: 1, flag: true }),
            op("beside", { column: 1, other: NONE }),
            op("beside", { column: 1, other: NONE, flag: true }),
          ),
      },
      ...[false, true].map((archived) => ({
        name: `removed with ${archived ? "an archived" : "a"} ticket in it`,
        enters: [
          "remove",
          "remove: column_not_empty",
          "remove: invalid_input",
          "remove: column_not_found",
        ],
        build: (): History => ({
          ticket: { column: 1, archived },
          ops: [
            op("remove", { column: 1 }),
            op("remove", { column: 1, other: 1, flag: true }),
            op("remove", { column: 1, other: NONE, flag: true }),
            op("remove", { column: 1, other: 3, flag: true }),
            op("remove", { column: 0 }),
          ],
        }),
      })),
      {
        name: "the last column stays, also without tickets",
        enters: ["remove", "remove: invalid_input"],
        build: (): History => ({
          ticket: null,
          ops: Array.from({ length: 5 }, () => op("remove")),
        }),
      },
      {
        name: "flags, and columns that do not exist",
        enters: [
          "flag",
          "flag: column_not_found",
          "place: column_not_found",
          "rename: column_not_found",
        ],
        build: (): History =>
          story(
            op("flag", { column: 1, flag: true }),
            op("flag", { column: 1 }),
            op("flag", { column: 4, flag: false }),
            op("flag", { column: NONE, flag: true }),
            op("place", { column: NONE, position: 0 }),
            op("rename", { column: NONE }),
          ),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "a column in second place",
        history: story(op("add", { position: 1 })),
      },
    ],
  },
  model,
  reached: (history) => [
    ...new Set(model(history).flatMap(({ state }) => (state ? [state] : []))),
  ],
  driver,
  check: (_history, trace, steps) => {
    const crash = differs("crash", LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, step] of steps.entries()) {
      const { call, errors, columns, ticket, returned } = step;
      const answer = seen(trace, `answer-${i}`);
      const owed = errors.find((e) => e === answer) ?? errors[0] ?? returned;
      const wrong =
        (call === null
          ? undefined
          : differs(`answer-${i}`, LAW, answer, owed)) ??
        differs(`columns-${i}`, LAW, seen(trace, `columns-${i}`), columns) ??
        differs(
          `other-board-${i}`,
          LAW,
          seen(trace, `other-board-${i}`),
          DEFAULTS,
        ) ??
        differs(`ticket-${i}`, LAW, seen(trace, `ticket-${i}`), ticket);
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the new column is last",
      law: LAW,
      history: { fixed: "a column in second place" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "columns-1"
            ? { ...o, value: [...DEFAULTS, ["qa", "QA", false]] }
            : o,
        ),
    },
    {
      name: "the new column has another ID",
      law: LAW,
      history: { fixed: "a column in second place" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "columns-1"
            ? {
                ...o,
                value: (o.value as Column[]).map((c) =>
                  c[0] === "qa" ? ["checks", c[1], c[2]] : c,
                ),
              }
            : o,
        ),
    },
  ],
});
