/**
 * This oracle owns two promises about links: each ticket shows its own links,
 * and a relationship name means one thing on a board. It owns
 * `src/core/links.ts`, and `addRelType` and `removeRelType` in
 * `src/core/boards.ts`.
 *
 * ```ts
 * link({ from: "OB1-1", type: "is-blocked-by", to: "OB1-2" })
 * get({ id: "OB1-1" }).links // → [{ type: "is-blocked-by", to: "OB1-2" }]
 * get({ id: "OB1-2" }).links // → [{ type: "blocks", to: "OB1-1" }]
 * link({ from: "OB1-1", type: "blocks", to: "OB1-9" }) // → with 100 links already: refused with `invalid_input`
 * addRelType({ id: "halts", inverse: "blocks" }) // → refused with `invalid_input`: `blocks` is taken
 * ```
 *
 * A link is stored once and shown at both ends, so one wrong direction tells
 * two agents the opposite of the truth about who waits for whom. When a name
 * belongs to two types, a ticket shows a link that the list filter for that
 * same name does not find.
 *
 * Links: for every sequence of links, unlinks, archives and purges, each ticket
 * shows exactly the links those calls imply, once each, from its own side, and
 * never more than 100. Authority: Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-23: a new link is refused when either ticket already has 100; PRD FR7,
 * FR10, FR15 to FR17; OQ-21 for repeated and missing links.
 *
 * Relationship names: for every new relationship type, it is refused if either
 * of its names already belongs to another type on the board. Authority: Decision
 * by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR14, which also refuses
 * a name that is not kebab case; OQ-21 for a type that links use.
 *
 * The model of the links is a set of sentences such as "1 blocks 2". A link adds
 * the sentence and its reverse, an unlink removes both, and a ticket shows the
 * sentences that start with it. The model of the names is the list of types that
 * were accepted. After every call the driver opens every ticket, or lists the
 * types of both boards.
 *
 * Limits: the order of the links is free, and so is the display name of a type. When a call breaks two rules, either
 * error is right. Links given to `create` go through the same code but are not
 * generated here. Links and types from before 2026-12-23 that break these rules
 * stay as they are.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect } from "effect";
import fc from "fast-check";
import { Boards } from "../../src/core/boards.ts";
import { type LinkRef, Links } from "../../src/core/links.ts";
import { Tickets } from "../../src/core/tickets.ts";
import {
  BOARDS,
  outcome,
  pick,
  type Refusal,
  type Run,
  seen,
  type Trace,
  world,
} from "./world.ts";

// ---------------------------------------------------------------------------
// Links: histories and model
// ---------------------------------------------------------------------------

/** Each name and what the other ticket shows. */
const REVERSE: Readonly<Record<string, string>> = {
  blocks: "is-blocked-by",
  "is-blocked-by": "blocks",
  relates: "relates",
  "parent-of": "child-of",
  "child-of": "parent-of",
};
const NAMES = Object.keys(REVERSE);
const UNKNOWN = "nothing";

const MAX_LINKS = 100;
/** Tickets 0 to 2 are on the first board and ticket 3 on the second one. */
const TICKETS = 4;
const ELSEWHERE = 3;

const KINDS = ["link", "unlink", "archive", "purge"] as const;

interface Op {
  readonly kind: (typeof KINDS)[number];
  readonly from: number;
  readonly type: string;
  readonly to: number;
}

interface History {
  /** How many links ticket 0 has at the start, to tickets 4 and up. */
  readonly crowd: number;
  readonly ops: readonly Op[];
}

/** The links ticket 0 starts with: each of the others has one of every name. */
const crowdLinks = (crowd: number): Array<readonly [string, number]> =>
  Array.from({ length: crowd }, (_, i) => [
    pick(NAMES, i),
    TICKETS + Math.floor(i / NAMES.length),
  ]);

interface Step {
  /** The errors that fit; none means the call works. */
  readonly errors: readonly string[];
  /** What each ticket shows, or null when it is gone. */
  readonly shown: ReadonlyArray<readonly string[] | null>;
  readonly states: readonly string[];
}

const linksModel = ({ crowd, ops }: History): Step[] => {
  const facts = new Set<string>();
  const say = (from: number, type: string, to: number) => [
    `${from} ${type} ${to}`,
    `${to} ${REVERSE[type]} ${from}`,
  ];
  const of = (ticket: number) =>
    [...facts].filter((fact) => fact.startsWith(`${ticket} `));
  const gone = new Set<number>();
  const archived = new Set<number>();
  for (const [type, to] of crowdLinks(crowd))
    for (const fact of say(0, type, to)) facts.add(fact);
  const count = TICKETS + Math.ceil(crowd / NAMES.length);
  const show = () =>
    Array.from({ length: count }, (_, ticket) =>
      gone.has(ticket) ? null : of(ticket).sort(),
    );
  const steps: Step[] = [{ errors: [], shown: show(), states: [] }];

  for (const { kind, from, type, to } of ops) {
    const errors: string[] = [];
    const states: string[] = [];
    if (kind === "archive" || kind === "purge") {
      if (gone.has(from)) errors.push("ticket_not_found");
      else {
        if (of(from).length > 0) states.push(`${kind} with links`);
        (kind === "purge" ? gone : archived).add(from);
        for (const fact of [...facts])
          if (fact.startsWith(`${from} `) || fact.endsWith(` ${from}`))
            facts.delete(fact);
      }
    } else {
      const ends = [from, to];
      if (from === to) errors.push("invalid_input");
      if (ends.some((t) => gone.has(t))) errors.push("ticket_not_found");
      if (ends.some((t) => archived.has(t))) errors.push("invalid_input");
      if (ends.includes(ELSEWHERE)) errors.push("invalid_input");
      if (type === UNKNOWN) errors.push("reltype_not_found");
      if (errors.length > 0)
        states.push(
          from === to
            ? "a ticket linked to itself"
            : ends.some((t) => archived.has(t))
              ? "a link to an archived ticket"
              : ends.includes(ELSEWHERE)
                ? "a link to another board"
                : type === UNKNOWN
                  ? "an unknown type"
                  : "a link to a purged ticket",
        );
      else {
        const known = facts.has(`${from} ${type} ${to}`);
        const full = ends.filter((t) => of(t).length >= MAX_LINKS);
        if (kind === "unlink") {
          if (!known) errors.push("link_not_found");
          else for (const fact of say(from, type, to)) facts.delete(fact);
          states.push(known ? "unlink" : "an unlink without a link");
        } else if (known)
          states.push(full.length ? "a repeat at the limit" : "a repeat");
        else if (full.length > 0) {
          errors.push("invalid_input");
          states.push(
            full.includes(from) ? "link 101" : "link 101 at the other end",
          );
        } else {
          for (const fact of say(from, type, to)) facts.add(fact);
          states.push(
            ends.some((t) => of(t).length === MAX_LINKS) ? "link 100" : "link",
          );
        }
      }
    }
    steps.push({ errors, shown: show(), states });
  }
  return steps;
};

// ---------------------------------------------------------------------------
// Links: the driver
// ---------------------------------------------------------------------------

const linksDriver = (
  { crowd, ops }: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const boards = yield* Boards;
      const tickets = yield* Tickets;
      const links = yield* Links;
      const board = BOARDS[0];
      yield* boards.addRelType({ board, id: "relates", inverse: "relates" });
      yield* boards.addRelType({ board, id: "parent-of", inverse: "child-of" });
      const ids: string[] = [];
      const count = TICKETS + Math.ceil(crowd / NAMES.length);
      for (let ticket = 0; ticket < count; ticket++)
        ids[ticket] = (yield* tickets.create({
          board: BOARDS[ticket === ELSEWHERE ? 1 : 0],
          title: `Ticket ${ticket}`,
        })).id;
      const id = (ticket: number) => ids[ticket] as string;
      const fact = (from: number, type: string, to: string) =>
        `${from} ${type} ${ids.indexOf(to)}`;
      for (const [type, to] of crowdLinks(crowd))
        yield* links.link({ from: id(0), type, to: id(to) });

      const look = (step: number): Run<void> =>
        Effect.gen(function* () {
          const shown: Array<readonly string[] | null> = [];
          for (const [ticket, ticketId] of ids.entries())
            shown.push(
              yield* Effect.match(tickets.get({ id: ticketId }), {
                onSuccess: (view) =>
                  view.links.map((l) => fact(ticket, l.type, l.to)).sort(),
                onFailure: () => null,
              }),
            );
          observe(`shown-${step}`, shown);
        });
      yield* look(0);
      for (const [i, op] of ops.entries()) {
        const ends = { from: id(op.from), type: op.type, to: id(op.to) };
        const answer: string =
          op.kind === "link"
            ? yield* Effect.match(links.link(ends), {
                // The answer names the link that was asked for, from either end.
                onSuccess: (made: LinkRef) =>
                  [
                    fact(ids.indexOf(made.from), made.type, made.to),
                    `${ids.indexOf(made.to)} ${REVERSE[made.type]} ${ids.indexOf(made.from)}`,
                  ].includes(`${op.from} ${op.type} ${op.to}`)
                    ? "ok"
                    : JSON.stringify(made),
                onFailure: (e: Refusal) => e.code ?? e._tag,
              })
            : yield* outcome(
                op.kind === "unlink"
                  ? links.unlink(ends)
                  : op.kind === "archive"
                    ? tickets.archive({ id: id(op.from) })
                    : tickets.purge({ id: id(op.from) }),
              );
        observe(`answer-${i + 1}`, answer);
        yield* look(i + 1);
      }
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// Links: the oracle
// ---------------------------------------------------------------------------

const LINKS_LAW = "links";

const op = (kind: Op["kind"], from = 0, type = "blocks", to = 1): Op => ({
  kind,
  from,
  type,
  to,
});

const LINK_STATES = [
  "link",
  "a repeat",
  "unlink",
  "an unlink without a link",
  "archive with links",
  "purge with links",
  "a ticket linked to itself",
  "a link to an archived ticket",
  "a link to a purged ticket",
  "a link to another board",
  "an unknown type",
  "link 100",
  "link 101",
  "link 101 at the other end",
  "a repeat at the limit",
] as const;

/** Whether an answer is one that the model allows. */
const fits = (errors: readonly string[], answer: unknown) =>
  errors.length === 0 ? answer === "ok" : errors.includes(String(answer));

oracleProperty({
  id: "links-each-side",
  owns: ["src/core/links.ts"],
  law: {
    statement:
      "For every sequence of links, unlinks, archives and purges, each ticket shows exactly the links those calls imply, once each, from its own side, and never more than 100.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR7, FR10, FR15 to FR17; OQ-21.",
    limits:
      "The order of the links is free. When a call breaks two rules, either error is right. Links given to create are not generated.",
  },
  histories: {
    arbitrary: fc.record<History>({
      crowd: fc.oneof(
        { weight: 6, arbitrary: fc.constant(0) },
        { weight: 1, arbitrary: fc.integer({ min: 98, max: 100 }) },
      ),
      ops: fc.array(
        fc.record<Op>({
          kind: fc.constantFrom<Op["kind"][]>(
            // Repeated entries are weights: a purge ends most of the story.
            "link",
            "link",
            "link",
            "link",
            "link",
            "unlink",
            "unlink",
            "archive",
            "purge",
          ),
          from: fc.constantFrom(0, 0, 0, 1, 1, 1, 2, 2, 2, ELSEWHERE),
          type: fc.constantFrom(...NAMES, ...NAMES, UNKNOWN),
          to: fc.constantFrom(0, 0, 0, 1, 1, 1, 2, 2, 2, ELSEWHERE),
        }),
        { maxLength: 14 },
      ),
    }),
    runs: 80,
    fixedSeeds: [71],
    states: [...LINK_STATES],
    constructed: [
      ...NAMES.map((name) => ({
        name: `${name}: linked, linked again, linked and removed from the other side`,
        enters: ["link", "a repeat", "unlink", "an unlink without a link"],
        build: (): History => ({
          crowd: 0,
          ops: [
            op("link", 0, name, 1),
            op("link", 0, name, 1),
            op("link", 1, REVERSE[name], 0),
            op("unlink", 0, name, 2),
            op("unlink", 1, REVERSE[name], 0),
            op("unlink", 0, name, 1),
          ],
        }),
      })),
      {
        name: "both directions between the same two tickets",
        enters: ["link", "unlink"],
        build: (): History => ({
          crowd: 0,
          ops: [
            op("link"),
            op("link", 1, "blocks", 0),
            op("link", 0, "relates"),
            op("unlink"),
          ],
        }),
      },
      ...(["archive", "purge"] as const).map((kind) => ({
        name: `${kind} a ticket with links at both ends`,
        enters: [
          `${kind} with links`,
          kind === "archive"
            ? "a link to an archived ticket"
            : "a link to a purged ticket",
        ],
        build: (): History => ({
          crowd: 0,
          ops: [
            op("link", 0, "blocks", 1),
            op("link", 2, "blocks", 0),
            op("link", 1, "parent-of", 2),
            op(kind, 0),
            op("link", 1, "blocks", 0),
            op("unlink", 0, "blocks", 1),
          ],
        }),
      })),
      {
        name: "refused links",
        enters: [
          "a ticket linked to itself",
          "a link to another board",
          "an unknown type",
        ],
        build: (): History => ({
          crowd: 0,
          ops: [
            op("link", 0, "blocks", 0),
            op("link", 0, "blocks", ELSEWHERE),
            op("link", ELSEWHERE, "blocks", 0),
            op("link", 0, UNKNOWN, 1),
          ],
        }),
      },
      {
        name: "100 links and one more, from each end",
        enters: [
          "link 100",
          "link 101",
          "link 101 at the other end",
          "a repeat at the limit",
        ],
        build: (): History => ({
          crowd: 99,
          ops: [
            op("link", 0, "relates", 1),
            op("link", 1, "relates", 0),
            op("link", 0, "blocks", 1),
            op("link", 1, "blocks", 0),
            op("unlink", 0, "relates", 1),
            op("link", 1, "blocks", 0),
          ],
        }),
      },
    ],
    bases: 1,
    fixed: [
      { name: "one link", history: { crowd: 0, ops: [op("link")] } },
      {
        name: "a link too many",
        history: { crowd: 100, ops: [op("link")] },
      },
    ],
  },
  model: linksModel,
  reached: (history) => [
    ...new Set(linksModel(history).flatMap(({ states }) => states)),
  ],
  driver: linksDriver,
  check: (_history, trace, steps) => {
    const crash = differs("crash", LINKS_LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, { errors, shown }] of steps.entries()) {
      const answer = seen(trace, `answer-${i}`);
      const wrong =
        (i > 0 && !fits(errors, answer)
          ? differs(`answer-${i}`, LINKS_LAW, answer, errors[0] ?? "ok")
          : undefined) ??
        differs(`shown-${i}`, LINKS_LAW, seen(trace, `shown-${i}`), shown);
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the other ticket shows the same name",
      law: LINKS_LAW,
      history: { fixed: "one link" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "shown-1"
            ? { ...o, value: [["0 blocks 1"], ["1 blocks 0"], [], []] }
            : o,
        ),
    },
    {
      name: "the link is shown twice",
      law: LINKS_LAW,
      history: { fixed: "one link" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "shown-1"
            ? {
                ...o,
                value: [
                  ["0 blocks 1", "0 blocks 1"],
                  ["1 is-blocked-by 0"],
                  [],
                  [],
                ],
              }
            : o,
        ),
    },
    {
      name: "link 101 is accepted",
      law: LINKS_LAW,
      history: { fixed: "a link too many" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer-1" ? { ...o, value: "ok" } : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Relationship names: histories, model and driver
// ---------------------------------------------------------------------------

/** The first two belong to the type that every new board has. */
const TYPE_NAMES = ["blocks", "is-blocked-by", "a", "b", "c", "d-2"] as const;
/** Names that are not kebab case. */
const BAD_NAMES = ["", "Blocks", "is blocked", "-a", "a-"] as const;
type TypeName = (typeof TYPE_NAMES | typeof BAD_NAMES)[number];

interface TypeOp {
  /** `use` links two tickets with the type. */
  readonly kind: "add" | "remove" | "use";
  readonly board: number;
  readonly id: TypeName;
  /** Null leaves it out: the type is its own inverse. */
  readonly inverse: TypeName | null;
}

type Pair = readonly [id: string, inverse: string];

interface TypeStep {
  /** What the call returned, or the error code. */
  readonly answer: unknown;
  /** The types of each board, by ID. */
  readonly types: readonly (readonly Pair[])[];
  readonly state: string;
}

const namesModel = (ops: readonly TypeOp[]): TypeStep[] => {
  let types: readonly (readonly Pair[])[] = BOARDS.map(() => [
    ["blocks", "is-blocked-by"],
  ]);
  /** The types that links use, as `board ID`. */
  const used = new Set<string>();
  return ops.map(({ kind, board, id, inverse }) => {
    const here = types[board] as readonly Pair[];
    const set = (next: readonly Pair[]) => {
      types = types.map((t, i) => (i === board ? next : t));
    };
    if (kind === "use") {
      const type = here.find((pair) => pair.includes(id));
      if (type) used.add(`${board} ${type[0]}`);
      return type
        ? { answer: "ok", types, state: "a used type" }
        : { answer: "reltype_not_found", types, state: "an unknown type" };
    }
    if (kind === "remove") {
      if (!here.some(([other]) => other === id))
        return { answer: "reltype_not_found", types, state: "an unknown type" };
      if (used.has(`${board} ${id}`))
        return {
          answer: "reltype_in_use",
          types,
          state: "a used type is removed",
        };
      set(here.filter(([other]) => other !== id));
      return { answer: { id }, types, state: "a removed type" };
    }
    const pair: Pair = [id, inverse ?? id];
    if (pair.some((name) => (BAD_NAMES as readonly string[]).includes(name)))
      return { answer: "invalid_input", types, state: "not kebab case" };
    const taken = here.flat();
    const clash = pair.map((name) => taken.includes(name));
    if (clash.includes(true))
      return {
        answer: "invalid_input",
        types,
        state: clash[0] ? "the ID is taken" : "the inverse is taken",
      };
    const elsewhere = types.some(
      (t, i) => i !== board && t.flat().some((name) => name === id),
    );
    set([...here, pair].sort(([x], [y]) => (x < y ? -1 : 1)));
    return {
      answer: { id, inverse: pair[1] },
      types,
      state: elsewhere ? "a name of the other board" : "a new type",
    };
  });
};

const NAMES_LAW = "relationship names";
const NAME_STATES = [
  "a new type",
  "a name of the other board",
  "the ID is taken",
  "the inverse is taken",
  "not kebab case",
  "a used type",
  "a removed type",
  "a used type is removed",
  "an unknown type",
] as const;

const add = (id: TypeName, inverse: TypeName | null, board = 0): TypeOp => ({
  kind: "add",
  board,
  id,
  inverse,
});
const other = (kind: "remove" | "use", id: TypeName, board = 0): TypeOp => ({
  kind,
  board,
  id,
  inverse: null,
});

oracleProperty({
  id: "links-relationship-names",
  owns: [
    "src/core/boards.ts#addRelType",
    "src/core/boards.ts#removeRelType",
    "src/core/boards.ts#listRelTypes",
  ],
  law: {
    statement:
      "For every new relationship type, it is refused if either of its names already belongs to another type on the board.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR14; OQ-21.",
    limits:
      "The display name of a type is free. Spaces around a name are not generated.",
  },
  histories: {
    arbitrary: fc.array(
      fc.record<TypeOp>({
        kind: fc.constantFrom<TypeOp["kind"][]>(
          "add",
          "add",
          "add",
          "remove",
          "use",
        ),
        board: fc.nat({ max: 1 }),
        id: fc.constantFrom<TypeName[]>(
          ...TYPE_NAMES,
          ...TYPE_NAMES,
          ...BAD_NAMES,
        ),
        inverse: fc.constantFrom<(TypeName | null)[]>(
          null,
          ...TYPE_NAMES,
          ...TYPE_NAMES,
          ...BAD_NAMES,
        ),
      }),
      { maxLength: 10 },
    ),
    runs: 80,
    fixedSeeds: [73],
    states: [...NAME_STATES],
    constructed: [
      {
        name: "each way to clash with a pair",
        enters: ["the ID is taken", "the inverse is taken", "a new type"],
        build: (): TypeOp[] => [
          add("blocks", "a"),
          add("is-blocked-by", "a"),
          add("is-blocked-by", null),
          add("a", "blocks"),
          add("a", "is-blocked-by"),
          add("a", "b"),
          add("c", "a"),
          add("c", "b"),
        ],
      },
      {
        name: "a clash with a symmetric type, and the same name elsewhere",
        enters: ["the inverse is taken", "a name of the other board"],
        build: (): TypeOp[] => [
          add("a", null),
          add("b", "a"),
          add("a", null, 1),
        ],
      },
      {
        name: "names that are not kebab case, on each side",
        enters: ["not kebab case"],
        build: (): TypeOp[] =>
          BAD_NAMES.flatMap((name) => [add(name, "a"), add("a", name)]),
      },
      {
        name: "a type that links use stays, on that board only",
        enters: ["a used type", "a used type is removed", "a removed type"],
        build: (): TypeOp[] => [
          other("use", "is-blocked-by"),
          other("remove", "blocks"),
          other("remove", "blocks", 1),
          other("use", "blocks", 1),
        ],
      },
      {
        name: "a removed type gives its names back",
        enters: ["a removed type", "an unknown type"],
        build: (): TypeOp[] => [
          other("remove", "blocks"),
          other("remove", "blocks"),
          add("is-blocked-by", "blocks"),
        ],
      },
    ],
    bases: 1,
    fixed: [{ name: "a taken inverse", history: [add("a", "blocks")] }],
  },
  model: namesModel,
  reached: (ops) => [...new Set(namesModel(ops).map(({ state }) => state))],
  driver: (ops, observe) =>
    world(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        const links = yield* Links;
        for (const [i, { kind, board: at, id, inverse }] of ops.entries()) {
          const board = pick(BOARDS, at);
          const answer = <A>(call: Run<A>, onSuccess: (made: A) => unknown) =>
            Effect.match(call, {
              onSuccess,
              onFailure: (e: Refusal): unknown => e.code ?? e._tag,
            });
          if (kind === "use") {
            const [from, to] = [
              yield* tickets.create({ board, title: "One end" }),
              yield* tickets.create({ board, title: "The other end" }),
            ];
            const link = { from: from.id, type: id, to: to.id };
            observe(`answer-${i}`, yield* outcome(links.link(link)));
          } else if (kind === "remove")
            observe(
              `answer-${i}`,
              yield* answer(
                boards.removeRelType({ board, id }),
                (made) => made,
              ),
            );
          else
            observe(
              `answer-${i}`,
              yield* answer(
                boards.addRelType({
                  board,
                  id,
                  ...(inverse === null ? {} : { inverse }),
                }),
                (made) => ({ id: made.id, inverse: made.inverse }),
              ),
            );
          const types: Pair[][] = [];
          for (const each of BOARDS)
            types.push(
              (yield* boards.listRelTypes({ board: each })).map(
                (r): Pair => [r.id, r.inverse],
              ),
            );
          observe(`types-${i}`, types);
        }
      }),
    ).catch((error: unknown) => {
      observe("crash", String(error));
    }),
  check: (_ops, trace, steps) => {
    const crash = differs("crash", NAMES_LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, { answer, types }] of steps.entries()) {
      const wrong =
        differs(`answer-${i}`, NAMES_LAW, seen(trace, `answer-${i}`), answer) ??
        differs(`types-${i}`, NAMES_LAW, seen(trace, `types-${i}`), types);
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "a taken name is accepted",
      law: NAMES_LAW,
      history: { fixed: "a taken inverse" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer-0" ? { ...o, value: "ok" } : o,
        ),
    },
  ],
});
