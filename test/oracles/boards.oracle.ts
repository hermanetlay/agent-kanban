/**
 * This oracle owns two promises about boards: an ID means one board forever, and
 * a request never lands on a board that nobody chose. It owns `create`,
 * `rename`, `remove`, `list` and the board rule in `src/core/boards.ts`, and
 * `src/core/board-id.ts`.
 *
 * ```ts
 * create({ name: "Learning Platform FE" }) // → LPF1
 * create({ name: "Lazy People's Fun" }) // → invalid_input: an apostrophe is not allowed
 * remove({ board: "LPF1" }); create({ name: "Learning Platform FE" }) // → LPF2
 * createTicket({ title: "x" }) // with two boards → board_required, and both are listed
 * ```
 *
 * Agents keep board and ticket IDs in their notes. An ID that is used again
 * makes an old note point at somebody else's work, and a guessed board puts
 * tickets where nobody looks for them.
 *
 * Boards: for every sequence of board creates, renames and deletes, each board
 * has the ID its name implies, no ID is used twice, and a delete removes only
 * that board's data. Authority: Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-23; PRD FR3 and FR3a; OQ-3.
 *
 * Choosing a board: for every request that needs a board, it uses the board you
 * name, or the only one there is, and otherwise is refused with the list of
 * boards. Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23;
 * PRD FR2, FR12e and FR23.
 *
 * For the first law the letters of each name are written down next to it, and
 * the model counts how often each set of letters was given out. Every new board
 * gets a ticket with a tag, a link and a claim, and after each call the driver
 * opens the tickets of every board there has been. For the second law it makes
 * every kind of request that takes a board, and reads from the answer which
 * board was used.
 *
 * Board message: for every request that is refused because no board was named,
 * the message says that a board must be named, lists the boards there are, and
 * never says there are several when there are not. Authority: Decision by Hermanet
 * Lay (GitHub hermanetlay), 2026-12-23; PRD FR23; RFC-0006 §4; OQ-11. The check
 * looks for the ID and name of each board, for a word that means more than one,
 * and, when there are no boards, for the command that makes one.
 *
 * Limits: names with two spaces inside are not generated: no document says
 * whether they are the same name as with one. The board is never empty text, but
 * `KB_BOARD` can be. One call at a time.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import fc from "fast-check";
import { boardOf } from "../../src/adapters/mcp/env.ts";
import { Boards } from "../../src/core/boards.ts";
import { Claims } from "../../src/core/claims.ts";
import { Links } from "../../src/core/links.ts";
import { Query } from "../../src/core/query.ts";
import { Tags } from "../../src/core/tags.ts";
import { Tickets } from "../../src/core/tickets.ts";
import {
  emptyWorld,
  pick,
  type Refusal,
  type Run,
  seen,
  type Trace,
} from "./world.ts";

// ---------------------------------------------------------------------------
// Boards: histories and the model
// ---------------------------------------------------------------------------

/** Names people give, and the letters of the ID. Null is a name that is refused. */
const LETTERS: Readonly<Record<string, string | null>> = {
  "Alpha Beta": "AB",
  "alpha-beta": "AB",
  "ALPHA BETA": "AB",
  another_board: "AB",
  A: "A",
  a: "A",
  "One 2 Three": "OT",
  "2nd Phase 3": "P",
  "  Alpha Beta ": "AB",
  " A": "A",
  [` ${"x".repeat(100)} `]: "X",
  "a b c d e f g": "ABCDE",
  "1 a 2 b 3 c 4 d 5 e 6 f": "ABCDE",
  ["x".repeat(100)]: "X",
  ["x".repeat(101)]: null,
  "2024": null,
  "3 4th": null,
  "": null,
  " ": null,
  "---": null,
  Café: null,
  "R&D": null,
  "It's": null,
};
const NAMES = Object.keys(LETTERS);
const GOOD = NAMES.filter((n) => LETTERS[n] !== null);
const BAD = NAMES.filter((n) => LETTERS[n] === null);

interface Op {
  readonly kind: "create" | "rename" | "delete";
  readonly name: string;
  /** Picks a board that exists, or one that does not. */
  readonly board: number;
}

interface BoardStep {
  readonly op: Op;
  /** The board that the call names, for a rename or a delete. */
  readonly target: string;
  /** What the call returns, or its error. */
  readonly answer: unknown;
  readonly boards: readonly { readonly id: string; readonly name: string }[];
  /** Every board there has been, and whether it is still there. */
  readonly ever: Readonly<Record<string, boolean>>;
  readonly state: string;
}

const UNKNOWN = "ZZ9";

const byId = <T extends { readonly id: string }>(boards: readonly T[]) =>
  [...boards].sort((a, b) => (a.id < b.id ? -1 : 1));

const boardsModel = (ops: readonly Op[]): BoardStep[] => {
  let boards: BoardStep["boards"] = [];
  const given: Record<string, number> = {};
  const ever: Record<string, boolean> = {};
  return ops.map((op) => {
    const { kind } = op;
    // Spaces around a name are not part of it.
    const name = op.name.trim();
    const target = pick([...boards.map((b) => b.id), UNKNOWN], op.board);
    const letters = LETTERS[op.name] as string | null;
    const holder = boards.find(
      (b) => b.name.toLowerCase() === name.toLowerCase(),
    );
    const step = (state: string, answer: unknown): BoardStep => ({
      op,
      target,
      answer,
      boards: byId(boards),
      ever: { ...ever },
      state: `${kind}: ${state}`,
    });
    const refused = (code: string, board_id?: string) =>
      step(code, board_id === undefined ? { code } : { code, board_id });
    if (kind !== "delete" && letters === null) return refused("invalid_input");
    if (kind !== "create" && target === UNKNOWN)
      return refused("board_not_found");
    if (kind === "delete") {
      boards = boards.filter((b) => b.id !== target);
      ever[target] = false;
      return step("ok", { board_id: target });
    }
    if (holder && (kind === "create" || holder.id !== target))
      return refused("board_exists", holder.id);
    if (kind === "rename") {
      boards = boards.map((b) => (b.id === target ? { id: target, name } : b));
      return step("ok", { board_id: target, name });
    }
    const number = (given[letters as string] ?? 0) + 1;
    given[letters as string] = number;
    const id = `${letters}${number}`;
    boards = [...boards, { id, name }];
    ever[id] = true;
    return step(number === 1 ? "ok" : "next number", {
      board_id: id,
      dated: true,
    });
  });
};

// ---------------------------------------------------------------------------
// Boards: the driver
// ---------------------------------------------------------------------------

/** What a call returned, or its error with the board it names. */
const answerOf = <A>(call: Run<A>, onSuccess: (value: A) => unknown) =>
  Effect.match(call, {
    onSuccess,
    onFailure: (e: Refusal & { board_id?: string }): unknown => ({
      code: e.code ?? e._tag,
      ...(e.board_id === undefined ? {} : { board_id: e.board_id }),
    }),
  });

/** Two linked tickets, one of them tagged and claimed. */
const fill = (board: string): Run<void> =>
  Effect.gen(function* () {
    const tickets = yield* Tickets;
    const { id } = yield* tickets.create({ board, title: board, tags: ["t"] });
    const { id: to } = yield* tickets.create({ board, title: "Other" });
    yield* (yield* Links).link({ from: id, type: "blocks", to });
    yield* (yield* Claims).claim({ id, holder: "ann" });
  });

const FULL = { title: true, tags: ["t"], links: 1, holder: "ann", log: 1 };

/** The first ticket of a board, with everything about it. */
const contents = (board: string): Run<unknown> =>
  Effect.gen(function* () {
    const id = `${board}-1`;
    return yield* answerOf(
      Effect.all([
        Effect.flatMap(Tickets, (tickets) => tickets.get({ id })),
        Effect.flatMap(Claims, (claims) => claims.history({ id })),
      ]),
      ([ticket, log]) => ({
        title: ticket.title === board,
        tags: ticket.tags,
        links: ticket.links.length,
        holder: ticket.claim?.holder,
        log: log.length,
      }),
    );
  });

/** Rows that belong to a board that is gone. No service shows them. */
const leftBehind: Run<number> = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  let rows = 0;
  for (const [table, column] of [
    ["claim_log", "ticket_id"],
    ["ticket_bodies", "ticket_id"],
    ["tags", "ticket_id"],
    ["claims", "ticket_id"],
    ["columns", "board_id"],
    ["reltypes", "board_id"],
    ["tickets", "id"],
  ])
    rows += (yield* sql.unsafe(
      `select 1 from ${table} where not exists (select 1 from boards b where ${table}.${column} = b.id or ${table}.${column} like b.id || '-%')`,
    )).length;
  return rows;
});

const boardsDriver = (
  ops: readonly Op[],
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  emptyWorld(
    Effect.gen(function* () {
      const boards = yield* Boards;
      for (const [i, { op, target, ever }] of boardsModel(ops).entries()) {
        const { kind, name } = op;
        // IDs work in lowercase too.
        const board = i % 2 ? target.toLowerCase() : target;
        const call: Run<{ board_id: string; name?: string }> =
          kind === "create"
            ? Effect.map(boards.create({ name }), ({ board_id, created }) => ({
                board_id,
                dated: !Number.isNaN(Date.parse(created)),
              }))
            : kind === "rename"
              ? boards.rename({ board, name })
              : boards.delete({ board });
        const answer = yield* answerOf(call, (made) => made);
        observe(`answer-${i}`, answer);
        if (kind === "create" && !("code" in (answer as object)))
          yield* fill((answer as { board_id: string }).board_id);
        observe(`boards-${i}`, byId(yield* boards.list()));
        const all: Record<string, unknown> = {};
        for (const id of Object.keys(ever)) all[id] = yield* contents(id);
        observe(`contents-${i}`, all);
        observe(`left-${i}`, yield* leftBehind);
      }
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// Boards: the oracle
// ---------------------------------------------------------------------------

const BOARDS_LAW = "boards";

const create = (name: string): Op => ({ kind: "create", name, board: 0 });
const rename = (board: number, name: string): Op => ({
  kind: "rename",
  name,
  board,
});
const remove = (board: number): Op => ({ kind: "delete", name: "A", board });

oracleProperty({
  id: "boards-ids",
  owns: [
    "src/core/board-id.ts#boardIdLetters",
    "src/core/boards.ts#create",
    "src/core/boards.ts#rename",
    "src/core/boards.ts#remove",
    "src/core/boards.ts#list",
    "src/core/boards.ts#validateBoardName",
    "src/core/boards.ts#bumpBoardCounter",
  ],
  law: {
    statement:
      "For every sequence of board creates, renames and deletes, each board has the ID its name implies, no ID is used twice, and a delete removes only that board's data.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR3, FR3a; OQ-3.",
    limits:
      "Names with two spaces inside are not generated. One call at a time.",
  },
  histories: {
    arbitrary: fc.array(
      fc.record<Op>({
        kind: fc.constantFrom<Op["kind"][]>(
          "create",
          "create",
          "create",
          "rename",
          "delete",
        ),
        name: fc.oneof(
          { weight: 5, arbitrary: fc.constantFrom(...GOOD) },
          { weight: 1, arbitrary: fc.constantFrom(...BAD) },
        ),
        board: fc.nat({ max: 8 }),
      }),
      { maxLength: 24 },
    ),
    runs: 60,
    fixedSeeds: [83],
    states: [
      "create: ok",
      "create: next number",
      "create: invalid_input",
      "create: board_exists",
      "rename: ok",
      "rename: invalid_input",
      "rename: board_exists",
      "rename: board_not_found",
      "delete: ok",
      "delete: board_not_found",
    ],
    constructed: [
      {
        name: "every name",
        enters: ["create: ok", "create: next number", "create: invalid_input"],
        build: (): Op[] => NAMES.map(create),
      },
      {
        name: "deleted and made again",
        enters: ["delete: ok", "create: next number"],
        build: (): Op[] => [
          create("Alpha Beta"),
          create("another_board"),
          remove(0),
          create("Alpha Beta"),
          remove(0),
          remove(0),
          create("alpha-beta"),
        ],
      },
      {
        name: "renamed, and its old name used again",
        enters: [
          "rename: ok",
          "rename: board_exists",
          "rename: invalid_input",
          "rename: board_not_found",
          "create: board_exists",
          "delete: board_not_found",
        ],
        build: (): Op[] => [
          create("Alpha Beta"),
          rename(0, "ALPHA BETA"),
          create("A"),
          // The boards are now A1 and AB1, in the order they were made.
          rename(1, "Alpha Beta"),
          rename(1, "2024"),
          rename(0, "One 2 Three"),
          create("Alpha Beta"),
          create("a"),
          rename(3, "a"),
          remove(3),
        ],
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "two boards, one deleted",
        history: [create("Alpha Beta"), create("A"), remove(0)],
      },
    ],
  },
  model: boardsModel,
  reached: (ops) => [...new Set(boardsModel(ops).map((s) => s.state))],
  driver: boardsDriver,
  check: (_ops, trace, steps) => {
    const crash = differs("crash", BOARDS_LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, { answer, boards, ever }] of steps.entries()) {
      const contentsOwed = Object.fromEntries(
        Object.entries(ever).map(([id, there]) => [
          id,
          there ? FULL : { code: "ticket_not_found" },
        ]),
      );
      const wrong =
        differs(
          `answer-${i}`,
          BOARDS_LAW,
          seen(trace, `answer-${i}`),
          answer,
        ) ??
        differs(
          `boards-${i}`,
          BOARDS_LAW,
          seen(trace, `boards-${i}`),
          boards,
        ) ??
        differs(
          `contents-${i}`,
          BOARDS_LAW,
          seen(trace, `contents-${i}`),
          contentsOwed,
        ) ??
        differs(`left-${i}`, BOARDS_LAW, seen(trace, `left-${i}`), 0);
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the delete also took another board's claim",
      law: BOARDS_LAW,
      history: { fixed: "two boards, one deleted" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "contents-2"
            ? {
                ...o,
                value: {
                  AB1: { code: "ticket_not_found" },
                  A1: { ...FULL, holder: undefined },
                },
              }
            : o,
        ),
    },
    {
      name: "the second board has the ID of the first",
      law: BOARDS_LAW,
      history: { fixed: "two boards, one deleted" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer-1"
            ? { ...o, value: { board_id: "AB1", dated: true } }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Choosing a board
// ---------------------------------------------------------------------------

type Ref = { readonly board?: string };

interface Request {
  /**
   * The board is needed even when there is only one, or not needed at all. An
   * argument cannot be left out; an unknown board stands in for that.
   */
  readonly board: "the rule" | "always" | "an argument" | "optional";
  /** Makes the request and says which board it used. */
  readonly run: (ref: Ref) => Run<string>;
}

/** Each board has a tag, a column and a type that only it has. */
const own = (board: string) => `only-${board.toLowerCase()}`;
const ownerOf = (names: readonly string[]) =>
  names
    .filter((n) => n.startsWith("only-"))
    .map((n) => n.slice("only-".length).toUpperCase())
    .join();

const REQUESTS: Readonly<Record<string, Request>> = {
  "create a ticket": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Tickets, (t) =>
        Effect.map(t.create({ ...ref, title: "x" }), (v) => v.board),
      ),
  },
  "create from a file": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Tickets, (t) =>
        Effect.map(
          t.createFromMarkdown({ ...ref, text: "# x" }),
          (v) => v.ticket.board,
        ),
      ),
  },
  "list tickets": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Query, (q) => Effect.map(q.list(ref), (v) => v.board)),
  },
  "list tags": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Tags, (t) =>
        Effect.map(t.list(ref), (tags) => ownerOf(tags.map((x) => x.name))),
      ),
  },
  "delete a tag": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Tags, (t) =>
        Effect.map(t.delete({ ...ref, tag: "shared" }), (changed) =>
          changed.map((x) => x.id.split("-")[0]).join(),
        ),
      ),
  },
  "list columns": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(b.listColumns(ref), (c) => ownerOf(c.map((x) => x.id))),
      ),
  },
  "add a column": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(b.addColumn({ ...ref, name: "QA" }), (c) => c.board_id),
      ),
  },
  "move a column": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(
          b.reorderColumn({ ...ref, column: "done", position: 0 }),
          (c) => ownerOf(c.map((x) => x.id)),
        ),
      ),
  },
  "list relationship types": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(b.listRelTypes(ref), (r) => ownerOf(r.map((x) => x.id))),
      ),
  },
  "add a relationship type": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(b.addRelType({ ...ref, id: "new" }), (r) => r.board_id),
      ),
  },
  "rename a board": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(b.rename({ ...ref, name: "New" }), (r) => r.board_id),
      ),
  },
  "delete a board": {
    board: "the rule",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(b.delete(ref), (r) => r.board_id),
      ),
  },
  "set the stale threshold": {
    board: "an argument",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(
          b.setStaleThreshold({ board: ref.board ?? UNKNOWN, minutes: 5 }),
          (r) => r.board,
        ),
      ),
  },
  "release a board's claims": {
    board: "always",
    run: (ref) =>
      Effect.flatMap(Claims, (c) =>
        Effect.map(c.releaseBoard({ ...ref, holder: "ann" }), (released) =>
          released.map((r) => r.ticket_id.split("-")[0]).join(),
        ),
      ),
  },
  "write a template": {
    board: "optional",
    run: (ref) =>
      Effect.flatMap(Tickets, (t) =>
        Effect.map(
          t.template(ref),
          (text) => /only-(\w+)/.exec(text)?.[1]?.toUpperCase() ?? "no board",
        ),
      ),
  },
  "resolve for a template": {
    board: "optional",
    run: (ref) =>
      Effect.flatMap(Boards, (b) =>
        Effect.map(b.resolveForTemplate(ref), (id) =>
          Option.getOrElse(id, () => "no board"),
        ),
      ),
  },
};
const REQUEST_NAMES = Object.keys(REQUESTS);

/** The boards a store can have, in the order they are listed. */
const STORE = [
  { id: "AB1", name: "Alpha Beta" },
  { id: "AB2", name: "Another Board" },
  { id: "C1", name: "Cee" },
] as const;

const GIVEN = [
  "nothing",
  "an empty KB_BOARD",
  "KB_BOARD",
  "an ID, and another KB_BOARD",
  "an ID",
  "an ID in lowercase",
  "a name",
  "an unknown ID",
] as const;

interface Choice {
  readonly boards: number;
  readonly request: string;
  readonly given: (typeof GIVEN)[number];
  readonly which: number;
}

/** The board that the request names, and the one in `KB_BOARD`. */
const refOf = ({
  boards,
  given,
  which,
}: Choice): Ref & { readonly env?: string } => {
  const { id, name } = pick(STORE.slice(0, Math.max(boards, 1)), which);
  switch (given) {
    case "nothing":
      return {};
    case "an empty KB_BOARD":
      return { env: "" };
    case "KB_BOARD":
      return { env: id };
    case "an ID, and another KB_BOARD":
      return { board: id, env: UNKNOWN };
    case "an ID":
      return { board: id };
    case "an ID in lowercase":
      return { board: id.toLowerCase() };
    case "a name":
      return { board: name };
    case "an unknown ID":
      return { board: UNKNOWN };
  }
};

const choiceModel = (choice: Choice) => {
  const there = STORE.slice(0, choice.boards);
  const { board: need } = REQUESTS[choice.request] as Request;
  // Releasing every claim never takes the board from KB_BOARD.
  const { env: found, board = (need !== "always" && found) || undefined } =
    refOf(choice);
  const refused = (code: string) => ({ code, boards: there });
  if (board !== undefined) {
    const match = there.find((b) => b.id === board.toUpperCase());
    return match ? { used: match.id } : refused("board_not_found");
  }
  if (need === "always") return refused("board_required");
  if (need === "an argument") return refused("board_not_found");
  if (there.length === 1) return { used: (there[0] as { id: string }).id };
  if (need === "optional") return { used: "no board" };
  return refused(there.length === 0 ? "board_not_found" : "board_required");
};

const CHOICE_LAW = "choosing a board";

const chooseBoard = (
  choice: Choice,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  emptyWorld(
    Effect.gen(function* () {
      const boards = yield* Boards;
      const tickets = yield* Tickets;
      for (const { id, name } of STORE.slice(0, choice.boards)) {
        yield* boards.create({ name });
        yield* boards.addColumn({ board: id, name: own(id) });
        yield* boards.addRelType({ board: id, id: own(id) });
        const ticket = yield* tickets.create({
          board: id,
          title: "x",
          tags: [own(id), "shared"],
        });
        if (choice.request !== "delete a tag")
          yield* (yield* Claims).claim({ id: ticket.id, holder: "ann" });
      }
      const { run, board: need } = REQUESTS[choice.request] as Request;
      const { env, ...args } = refOf(choice);
      // That the adapters do the same is owned by release-claims.oracle.ts.
      const board =
        need === "always" ? args.board : boardOf(args, { KB_BOARD: env });
      const ref = board === undefined ? {} : { board };
      observe(
        "answer",
        yield* Effect.match(run(ref), {
          onSuccess: (used): unknown => ({ used }),
          onFailure: (
            e: Refusal & { boards?: readonly unknown[]; message?: string },
          ) => {
            observe("message", e.message);
            return { code: e.code ?? e._tag, boards: e.boards };
          },
        }),
      );
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

const choiceState = (choice: Choice) =>
  `${Math.min(choice.boards, 2)} boards, ${choice.given}`;

oracleProperty({
  id: "boards-choice",
  owns: [
    "src/core/boards.ts#resolveBoardId",
    "src/core/boards.ts#resolveRequiredBoardId",
    "src/core/boards.ts#resolveForTemplate",
    "src/adapters/mcp/env.ts#boardOf",
  ],
  law: {
    statement:
      "For every request that needs a board, it uses the board you name, or the only one there is, and otherwise is refused with the list of boards.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR2, FR12e, FR23.",
    limits:
      "The board is never empty text. A template needs no board, and releasing the claims of a board always needs one.",
  },
  histories: {
    arbitrary: fc.record<Choice>({
      boards: fc.nat({ max: STORE.length }),
      request: fc.constantFrom(...REQUEST_NAMES),
      given: fc.constantFrom(...GIVEN),
      which: fc.nat({ max: 5 }),
    }),
    runs: 100,
    fixedSeeds: [89],
    states: [
      ...REQUEST_NAMES,
      ...[0, 1, 2].flatMap((n) => GIVEN.map((g) => `${n} boards, ${g}`)),
    ],
    constructed: REQUEST_NAMES.flatMap((request) =>
      [0, 1, 2].flatMap((boards) =>
        GIVEN.map((given) => ({
          name: `${request}: ${boards} boards, ${given}`,
          enters: [request, `${boards} boards, ${given}`],
          build: (): Choice => ({ boards, request, given, which: 1 }),
        })),
      ),
    ),
    bases: 1,
    fixed: [
      {
        name: "a list without a board, with two boards",
        history: {
          boards: 2,
          request: "list tickets",
          given: "nothing",
          which: 0,
        },
      },
    ],
  },
  model: choiceModel,
  reached: (choice) => [choice.request, choiceState(choice)],
  driver: chooseBoard,
  check: (_choice, trace, owed) =>
    differs("crash", CHOICE_LAW, seen(trace, "crash"), undefined) ??
    differs("answer", CHOICE_LAW, seen(trace, "answer"), owed) ??
    pass,
  calibrations: [
    {
      name: "the first board is guessed",
      law: CHOICE_LAW,
      history: { fixed: "a list without a board, with two boards" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer" ? { ...o, value: { used: "AB1" } } : o,
        ),
    },
    {
      name: "the list of boards is not complete",
      law: CHOICE_LAW,
      history: { fixed: "a list without a board, with two boards" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer"
            ? {
                ...o,
                value: { code: "board_required", boards: STORE.slice(0, 1) },
              }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// The message when no board was named
// ---------------------------------------------------------------------------

const MESSAGE_LAW = "board message";

/** What a reader learns from the message. */
const told = (message: string) => ({
  "asks for a board": /--board|kb board create/.test(message),
  "lists the boards": STORE.filter(({ id, name }) =>
    message.includes(`${id} (${name})`),
  ).map(({ id }) => id),
  "says there are several": /several|more than one|boards exist;/i.test(
    message,
  ),
  "says how to make one": message.includes("kb board create"),
});

const noBoardNamed = (choice: Choice): boolean => {
  const { code } = choiceModel(choice) as { code?: string };
  return code === "board_required";
};

oracleProperty({
  id: "boards-message",
  owns: ["src/core/errors.ts#BoardRequired.message"],
  law: {
    statement:
      "For every request that is refused because no board was named, the message says that a board must be named, lists the boards there are, and never says there are several when there are not.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR23; RFC-0006 §4; OQ-11.",
    limits:
      "Only board_required is meant. The other words of the message are free.",
  },
  histories: {
    arbitrary: fc.record<Choice>({
      boards: fc.nat({ max: STORE.length }),
      request: fc.constantFrom(
        "release a board's claims",
        ...REQUEST_NAMES.filter((n) => REQUESTS[n]?.board === "the rule"),
      ),
      given: fc.constantFrom<Choice["given"][]>(
        "nothing",
        "an empty KB_BOARD",
        "KB_BOARD",
      ),
      which: fc.nat({ max: 5 }),
    }),
    runs: 40,
    fixedSeeds: [97],
    states: ["0 boards", "1 boards", "2 boards", "3 boards"],
    constructed: [0, 1, 2, 3].map((boards) => ({
      name: `release claims with ${boards} boards`,
      enters: [`${boards} boards`],
      build: (): Choice => ({
        boards,
        request: "release a board's claims",
        given: "nothing",
        which: 0,
      }),
    })),
    bases: 1,
    fixed: [
      {
        name: "release claims with one board",
        history: {
          boards: 1,
          request: "release a board's claims",
          given: "nothing",
          which: 0,
        },
      },
    ],
  },
  model: (choice) =>
    noBoardNamed(choice)
      ? {
          "asks for a board": true,
          "lists the boards": STORE.slice(0, choice.boards).map((b) => b.id),
          "says there are several": choice.boards > 1,
          "says how to make one": choice.boards === 0,
        }
      : null,
  reached: (choice) =>
    noBoardNamed(choice) ? [`${choice.boards} boards`] : [],
  driver: chooseBoard,
  check: (_choice, trace, owed) =>
    differs("crash", MESSAGE_LAW, seen(trace, "crash"), undefined) ??
    (owed === null
      ? undefined
      : differs(
          "message",
          MESSAGE_LAW,
          told(String(seen(trace, "message"))),
          owed,
        )) ??
    pass,
  calibrations: [
    {
      name: "several boards, with only one there",
      law: MESSAGE_LAW,
      history: { fixed: "release claims with one board" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "message"
            ? {
                ...o,
                value:
                  "Several boards exist; pass --board with one of: AB1 (Alpha Beta).",
              }
            : o,
        ),
    },
  ],
});
