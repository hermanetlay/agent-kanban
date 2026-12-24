/**
 * This oracle owns four promises about one list of tickets on a board that
 * does not change: it shows only what was asked for, it says about each ticket
 * what opening that ticket says, its pages together are the whole answer,
 * and a cursor only works where it belongs. It owns `list`, `read`, `toSummary`,
 * `canonicalTags`, `resolveLinkTypes`, `encodeCursor` and `decodeCursor` in
 * `src/core/query.ts`.
 *
 * ```ts
 * list({ tags: ["a", "b"], claimed: false }) // → tickets tagged a or b that nobody holds
 * list({ has_link: ["blocks"], no_link: ["relates"] }) // → tickets that block another and have no "relates" link
 * list({ limit: 3 }) // → 3 tickets and a `next_cursor`, until the last page, which has no cursor
 * list({ limit: 3, cursor: "one letter wrong" }) // → refused with `invalid_input`
 * list({}).tickets[0] // → the same title, column, rank, tags, rev, holder and stale mark as get({ id })
 * ```
 *
 * An agent picks its work from a list: free tickets, in a column, that nothing
 * blocks. A filter that is ignored hands it a ticket somebody holds, a wrong
 * mark in a summary does the same, and a page that ends too early hides work.
 * None of the three gives an error. An agent also copies each cursor letter by
 * letter, and one wrong letter could start the next page in the wrong place.
 *
 * Filters: for every filtered list, every ticket shown matches all the filters.
 * Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD
 * FR19 and FR22, RFC-0003 §4 for what each filter means: any of the tags, all
 * of the `has_link` types, none of the `no_link` types, each type read from the
 * ticket's own side. A claim is stale when it is older than the threshold, so
 * not yet at exactly 30 minutes. Active and archived tickets never mix.
 *
 * Details: for every ticket in a list, its title, column, rank, tags, revision,
 * holder and stale mark are the same as when you open that ticket. Authority:
 * Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23.
 *
 * Complete paging: for every page size, following the cursors gives every
 * matching ticket once, in board order, and only the last page has no cursor.
 * Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD
 * FR22a. Archived tickets have no board order; they come by ticket number, by
 * the decision of the same day in `paging.oracle.ts`.
 *
 * Cursors: for every cursor that was damaged, or that came from another board or
 * other filters, the list refuses it with `invalid_input`; the same filters
 * written another way still work. Authority: Decision by Hermanet Lay (GitHub
 * hermanetlay), 2026-12-23, and OQ-13 for the error.
 *
 * The model keeps a plain board: one list of tickets per column, top to bottom,
 * and for each ticket its tags, claim, links and number of edits. A filter is a
 * question asked of one ticket, and board order is the columns read one after
 * another. It knows nothing of ranks, queries or cursors. For the details, both
 * answers come from the real code, so the check also compares the opened ticket
 * with the model: two answers that are wrong in the same way do not pass. Only
 * the rank has no model here; `ranks.oracle.ts` owns it.
 *
 * Limits: one board, and no change while the list is read (`paging.oracle.ts`
 * owns that). A page size outside 1 to 200 and an unknown column or link type are
 * owned by `claims.oracle.ts`. The model does not look inside a cursor: the driver
 * says whether the text it sent back is the text it got, and it makes each
 * mistake at every place in the cursor.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import fc from "fast-check";
import { Boards, BoardsLive } from "../../src/core/boards.ts";
import { Claims, ClaimsLive } from "../../src/core/claims.ts";
import { DbLive } from "../../src/core/db.ts";
import { FaultsNoop } from "../../src/core/faults.ts";
import { Links, LinksLive } from "../../src/core/links.ts";
import { migrate } from "../../src/core/migrations.ts";
import {
  Query,
  type QueryListInput,
  type QueryListResult,
  QueryLive,
} from "../../src/core/query.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { Tickets, TicketsLive } from "../../src/core/tickets.ts";

process.env.XDG_CONFIG_HOME = "/nonexistent/kb-oracle";

// ---------------------------------------------------------------------------
// The world: the real services on an in-memory store
// ---------------------------------------------------------------------------

const T0 = Date.parse("2026-12-18T10:00:00Z");
/** The default stale threshold (PRD FR19). */
const THRESHOLD = 30 * 60 * 1000;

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
    // A symmetric type, next to the default pair blocks / is-blocked-by.
    yield* boards.addRelType({ id: "relates", inverse: "relates" });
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

const COLUMNS = ["backlog", "todo", "in-progress", "review", "done"] as const;
type Column = (typeof COLUMNS)[number];
const TAGS = ["a", "b", "c"] as const;
/** The names a link can be filtered by: both sides of a pair, and a symmetric type. */
const LINK_NAMES = ["blocks", "is-blocked-by", "relates"] as const;
type LinkName = (typeof LINK_NAMES)[number];
type Claim = "none" | "fresh" | "stale";

interface TicketSpec {
  readonly column: Column;
  readonly tags: readonly string[];
  readonly claim: Claim;
  readonly archived: boolean;
  /** How many times its title is changed; each one adds 1 to `rev`. */
  readonly edits: number;
}

interface Filter {
  readonly archived: boolean;
  readonly column: Column | null;
  /** Null leaves the filter out; an empty list is no filter (RFC-0004 §4). */
  readonly tags: readonly string[] | null;
  readonly claimed: boolean | null;
  readonly stale: boolean | null;
  readonly has_link: readonly LinkName[] | null;
  readonly no_link: readonly LinkName[] | null;
}

/** Numbers pick from the tickets there are (`pick % length`). */
interface History {
  readonly tickets: readonly TicketSpec[];
  readonly moves: ReadonlyArray<{
    readonly ticket: number;
    readonly column: Column;
  }>;
  readonly links: ReadonlyArray<{
    readonly from: number;
    readonly to: number;
    readonly type: "blocks" | "relates";
  }>;
  /** A column that moves to the front once the tickets are in place. */
  readonly front: Column | null;
  readonly filter: Filter;
  /** Null asks for the default page size, 50 (PRD FR22a). */
  readonly limit: number | null;
}

interface Plan extends History {
  readonly links: ReadonlyArray<{
    readonly from: number;
    readonly to: number;
    readonly type: "blocks" | "relates";
  }>;
}

/** Leaves out links the app refuses: to itself, to an archived ticket, or a second time. */
const resolve = (h: History): Plan => {
  const active = h.tickets.flatMap((t, i) => (t.archived ? [] : [i]));
  const taken = new Set<string>();
  return {
    ...h,
    moves: h.tickets.length
      ? h.moves.map((m) => ({ ...m, ticket: m.ticket % h.tickets.length }))
      : [],
    links: h.links.flatMap((link) => {
      const from = active[link.from % active.length];
      const to = active[link.to % active.length];
      if (from === undefined || to === undefined || from === to) return [];
      const pair = `${link.type} ${Math.min(from, to)} ${Math.max(from, to)}`;
      if (taken.has(pair)) return [];
      taken.add(pair);
      return [{ from, to, type: link.type }];
    }),
  };
};

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

/** What a ticket says about itself, except for its rank. */
interface Facts {
  readonly title: string;
  readonly column: string;
  readonly tags: readonly string[];
  readonly rev: number;
  readonly holder: string | null;
  readonly stale: boolean;
}

interface Expected {
  readonly facts: readonly Facts[];
  /** Whether each ticket is in the answer. */
  readonly matches: readonly boolean[];
  /** The whole answer, in order. */
  readonly answer: readonly number[];
}

const titleOf = (ticket: number, edits: number) =>
  edits === 0 ? `Ticket ${ticket}` : `Ticket ${ticket}, edit ${edits}`;
const holderOf = (ticket: number) => `agent-${ticket}`;

const model = (plan: Plan): Expected => {
  // PRD FR8 and FR9: a new ticket goes to the top, a moved one to the bottom.
  const board = new Map<Column, number[]>(COLUMNS.map((c) => [c, []]));
  for (const [ticket, { column }] of plan.tickets.entries())
    board.get(column)?.unshift(ticket);
  for (const { ticket, column } of plan.moves) {
    for (const [c, list] of board)
      board.set(
        c,
        list.filter((t) => t !== ticket),
      );
    board.get(column)?.push(ticket);
  }
  const home = (ticket: number) =>
    COLUMNS.find((c) => board.get(c)?.includes(ticket)) as Column;

  const facts = plan.tickets.map(
    (t, ticket): Facts => ({
      title: titleOf(ticket, t.edits),
      column: home(ticket),
      tags: TAGS.filter((tag) => t.tags.includes(tag)),
      rev: 1 + t.edits,
      holder: t.claim === "none" ? null : holderOf(ticket),
      stale: t.claim === "stale",
    }),
  );

  /** A ticket's links, each named from its own side (PRD FR22). */
  const linkNames = (ticket: number): LinkName[] =>
    plan.links.flatMap(({ from, to, type }): LinkName[] => {
      if (from === ticket) return [type];
      if (to !== ticket) return [];
      return [type === "blocks" ? "is-blocked-by" : type];
    });
  const f = plan.filter;
  const matches = facts.map((ticket, i) => {
    const names = linkNames(i);
    return (
      plan.tickets[i]?.archived === f.archived &&
      (f.column === null || ticket.column === f.column) &&
      (!f.tags?.length || f.tags.some((tag) => ticket.tags.includes(tag))) &&
      (f.claimed === null || (ticket.holder !== null) === f.claimed) &&
      (f.stale === null || ticket.stale === f.stale) &&
      (f.has_link ?? []).every((name) => names.includes(name)) &&
      !(f.no_link ?? []).some((name) => names.includes(name))
    );
  });

  const columns = [
    ...COLUMNS.filter((c) => c === plan.front),
    ...COLUMNS.filter((c) => c !== plan.front),
  ];
  const order = f.archived
    ? facts.map((_, ticket) => ticket)
    : columns.flatMap((c) => board.get(c) ?? []);
  return { facts, matches, answer: order.filter((t) => matches[t]) };
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

/** One ticket as a list or `get` shows it; `ticket` is its place in the plan. */
interface Shown extends Facts {
  readonly ticket: number;
  readonly rank: string;
}

interface Page {
  readonly tickets: readonly Shown[];
  readonly last: boolean;
}

/** More pages than any generated board can fill. */
const MAX_PAGES = 60;

/** Builds the planned board and returns the ID of each ticket. */
const setUp = (plan: Plan): Run<readonly string[]> =>
  Effect.gen(function* () {
    const boards = yield* Boards;
    const tickets = yield* Tickets;
    const claims = yield* Claims;
    const links = yield* Links;
    const ids: string[] = [];
    for (const [ticket, { column, tags }] of plan.tickets.entries())
      ids[ticket] = (yield* tickets.create({
        title: titleOf(ticket, 0),
        column,
        tags,
      })).id;
    const id = (ticket: number) => ids[ticket] as string;
    for (const move of plan.moves)
      yield* tickets.move({ id: id(move.ticket), column: move.column });
    for (const { from, to, type } of plan.links)
      yield* links.link({ from: id(from), type, to: id(to) });
    for (const [ticket, { edits, archived }] of plan.tickets.entries()) {
      for (let edit = 1; edit <= edits; edit++)
        yield* tickets.update({ id: id(ticket), title: titleOf(ticket, edit) });
      if (archived) yield* tickets.archive({ id: id(ticket) });
    }
    if (plan.front !== null)
      yield* boards.reorderColumn({ column: plan.front, position: 0 });
    // When the list is read, a fresh claim is exactly as old as the
    // threshold and a stale one is a second older.
    for (const age of ["stale", "fresh"] as const) {
      for (const [ticket, { claim }] of plan.tickets.entries())
        if (claim === age)
          yield* claims.claim({ id: id(ticket), holder: holderOf(ticket) });
      yield* TestClock.adjust(age === "stale" ? 1000 : THRESHOLD);
    }
    return ids;
  });

const inputOf = (f: Filter, limit: number | null): QueryListInput => ({
  ...(f.archived ? { archived: true } : {}),
  ...(f.column === null ? {} : { column: f.column }),
  ...(f.tags === null ? {} : { tags: f.tags }),
  ...(f.claimed === null ? {} : { claimed: f.claimed }),
  ...(f.stale === null ? {} : { stale: f.stale }),
  ...(f.has_link === null ? {} : { has_link: f.has_link }),
  ...(f.no_link === null ? {} : { no_link: f.no_link }),
  ...(limit === null ? {} : { limit }),
});

const driver = (
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      const query = yield* Query;
      const ids = yield* setUp(plan);
      const input = inputOf(plan.filter, plan.limit);
      const pages: Page[] = [];
      let cursor: string | undefined;
      do {
        const page: QueryListResult = yield* query.list({
          ...input,
          ...(cursor === undefined ? {} : { cursor }),
        });
        cursor = page.next_cursor;
        pages.push({
          tickets: page.tickets.map(({ id, ...rest }) => ({
            ticket: ids.indexOf(id),
            ...rest,
          })),
          last: cursor === undefined,
        });
      } while (cursor !== undefined && pages.length < MAX_PAGES);
      observe("pages", pages);

      const opened: Shown[] = [];
      for (const { ticket } of pages.flatMap((p) => p.tickets)) {
        const { title, column, rank, tags, rev, claim } = yield* tickets.get({
          id: ids[ticket] as string,
        });
        opened.push({
          ticket,
          title,
          column,
          rank,
          tags,
          rev,
          holder: claim?.holder ?? null,
          stale: claim === null ? false : claim.stale,
        });
      }
      observe("opened", opened);
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

const shownIn = (trace: Trace): readonly Shown[] =>
  (seen(trace, "pages") as readonly Page[]).flatMap((p) => p.tickets);

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const maybe = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | null> =>
  fc.oneof(
    { weight: 3, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: arb },
  );

const filterArb: fc.Arbitrary<Filter> = fc.record<Filter>({
  archived: fc.boolean(),
  column: maybe(fc.constantFrom<Column[]>(...COLUMNS)),
  tags: maybe(fc.subarray([...TAGS])),
  claimed: maybe(fc.boolean()),
  stale: maybe(fc.boolean()),
  has_link: maybe(fc.subarray([...LINK_NAMES])),
  no_link: maybe(fc.subarray([...LINK_NAMES])),
});

const ticketArb: fc.Arbitrary<TicketSpec> = fc.record<TicketSpec>({
  column: fc.constantFrom<Column[]>(...COLUMNS),
  tags: fc.subarray([...TAGS]),
  claim: fc.constantFrom<Claim[]>("none", "fresh", "stale"),
  archived: fc.boolean(),
  edits: fc.nat({ max: 2 }),
});

const historyShape = {
  tickets: fc.array(ticketArb, { maxLength: 51 }),
  moves: fc.array(
    fc.record({
      ticket: fc.nat({ max: 50 }),
      column: fc.constantFrom<Column[]>(...COLUMNS),
    }),
    { maxLength: 5 },
  ),
  links: fc.array(
    fc.record({
      from: fc.nat({ max: 50 }),
      to: fc.nat({ max: 50 }),
      type: fc.constantFrom<("blocks" | "relates")[]>("blocks", "relates"),
    }),
    { maxLength: 12 },
  ),
  front: maybe(fc.constantFrom<Column[]>(...COLUMNS)),
  filter: filterArb,
  limit: fc.oneof(
    { weight: 5, arbitrary: fc.integer({ min: 1, max: 6 }) },
    // The default page size, and the largest one.
    { weight: 1, arbitrary: fc.constantFrom(null, 200) },
  ),
};

const historyArb: fc.Arbitrary<History> = fc.record<History>(historyShape);

const NO_FILTER: Filter = {
  archived: false,
  column: null,
  tags: null,
  claimed: null,
  stale: null,
  has_link: null,
  no_link: null,
};

/**
 * 24 tickets, spread so that each filter, and each pair of filters, finds some
 * tickets and leaves some out. Every fourth one is archived.
 */
const MIXED: Omit<History, "filter" | "limit"> = {
  tickets: Array.from({ length: 24 }, (_, i) => ({
    column: COLUMNS[i % 3] as Column,
    tags: TAGS.filter((_tag, bit) => (i >> bit) % 2 === 1),
    claim: (["none", "fresh", "stale"] as const)[(i + (i >> 2)) % 3] as Claim,
    archived: i % 4 === 3,
    edits: i % 3,
  })),
  moves: [
    { ticket: 0, column: "review" },
    { ticket: 4, column: "todo" },
    { ticket: 9, column: "backlog" },
  ],
  links: Array.from({ length: 12 }, (_, i) => ({
    from: i,
    to: i + 5,
    type: i % 3 === 0 ? ("relates" as const) : ("blocks" as const),
  })),
  front: "todo",
};

const mixed = (filter: Partial<Filter>, limit: number | null = 4): History => ({
  ...MIXED,
  filter: { ...NO_FILTER, ...filter },
  limit,
});

const FILTERED = [
  { column: "todo" },
  { tags: ["a"] },
  { tags: ["a", "c"] },
  { tags: [] },
  { claimed: true },
  { claimed: false },
  { stale: true },
  { stale: false },
  { has_link: ["blocks"] },
  { has_link: ["is-blocked-by"] },
  { has_link: ["relates"] },
  { has_link: ["blocks", "is-blocked-by"] },
  { has_link: [] },
  { no_link: ["blocks"] },
  { no_link: ["is-blocked-by"] },
  { no_link: ["relates"] },
  { no_link: ["blocks", "relates"] },
  { claimed: false, no_link: ["is-blocked-by"] },
  { archived: true, tags: ["b"] },
  { archived: true, claimed: true },
  { archived: true, stale: true },
  { archived: true, column: "todo" },
] satisfies Partial<Filter>[];

/** The filters a history really uses: given, and not an empty list. */
const filtersOf = (f: Filter): string[] =>
  Object.entries(f).flatMap(([name, value]) =>
    value === null ||
    (value === false && name === "archived") ||
    (Array.isArray(value) && value.length === 0)
      ? []
      : [name],
  );

const STATES = [
  "archived",
  "column",
  "tags",
  "claimed",
  "stale",
  "has_link",
  "no_link",
  "two filters",
  "an empty answer",
  "more than one page",
  "a full last page",
  "50 tickets on a page by default",
] as const;

const reached = (plan: Plan, trace: Trace): string[] => {
  const pages = seen(trace, "pages") as readonly Page[] | undefined;
  if (pages === undefined) return [];
  const filters = filtersOf(plan.filter);
  return [
    ...filters,
    ...(filters.length >= 2 ? ["two filters"] : []),
    ...(shownIn(trace).length === 0 ? ["an empty answer"] : []),
    ...(pages.length > 1 ? ["more than one page"] : []),
    ...(pages.at(-1)?.tickets.length === plan.limit
      ? ["a full last page"]
      : []),
    ...(plan.limit === null && pages[0]?.tickets.length === 50
      ? ["50 tickets on a page by default"]
      : []),
  ];
};

const histories = (seed: number) => ({
  arbitrary: historyArb,
  runs: 60,
  fixedSeeds: [seed],
  states: [...STATES],
  constructed: [
    ...FILTERED.map((filter) => {
      const filters = filtersOf({ ...NO_FILTER, ...filter });
      return {
        name: `a mixed board, ${JSON.stringify(filter)}`,
        enters: [...filters, ...(filters.length >= 2 ? ["two filters"] : [])],
        build: (): History => mixed(filter),
      };
    }),
    {
      name: "one ticket on each page",
      enters: ["more than one page", "a full last page"],
      build: (): History => mixed({}, 1),
    },
    {
      name: "a last page that is exactly full",
      enters: ["more than one page", "a full last page"],
      build: (): History => mixed({}, 6),
    },
    {
      name: "nothing matches",
      enters: ["an empty answer"],
      build: (): History => mixed({ claimed: false, stale: true }),
    },
    {
      name: "51 tickets and no page size",
      enters: ["50 tickets on a page by default", "more than one page"],
      build: (): History => ({
        tickets: Array.from({ length: 51 }, (_, i) => ({
          column: COLUMNS[i % 2] as Column,
          tags: [],
          claim: "none" as const,
          archived: false,
          edits: 0,
        })),
        moves: [],
        links: [],
        front: null,
        filter: NO_FILTER,
        limit: null,
      }),
    },
  ],
  bases: 1,
  fixed: [
    { name: "the whole mixed board", history: mixed({}) },
    { name: "free tickets", history: mixed({ claimed: false }) },
    { name: "the largest page", history: mixed({}, 200) },
  ],
});

const onPages = (
  trace: Trace,
  change: (pages: readonly Page[]) => readonly Page[],
) =>
  trace.map((o) =>
    o.checkpoint === "pages"
      ? { ...o, value: change(o.value as readonly Page[]) }
      : o,
  );

oracleProperty({
  id: "list-filters",
  owns: [
    "src/core/query.ts#list",
    "src/core/query.ts#read",
    "src/core/query.ts#canonicalTags",
    "src/core/query.ts#resolveLinkTypes",
  ],
  law: {
    statement:
      "For every filtered list, every ticket shown matches all the filters.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR19, FR22; RFC-0003 §4.",
    limits:
      "Tickets that are missing from the list are owned by complete paging. Unknown columns and link types are not generated.",
  },
  histories: histories(41),
  resolve,
  model,
  reached,
  driver,
  check: (_plan, trace, expected) =>
    differs("crash", "filters", seen(trace, "crash"), undefined) ??
    differs(
      "pages",
      "filters",
      shownIn(trace)
        .map((t) => t.ticket)
        .filter((t) => expected.matches[t] !== true),
      [],
    ) ??
    pass,
  calibrations: [
    {
      name: "the filter is ignored",
      law: "filters",
      history: { fixed: "free tickets" },
      corrupt: (trace) =>
        onPages(trace, (pages) =>
          pages.map((page) => ({
            ...page,
            tickets: MIXED.tickets.map((_, ticket) => ({
              ...(page.tickets[0] as Shown),
              ticket,
            })),
          })),
        ),
    },
  ],
});

oracleProperty({
  id: "list-details",
  owns: ["src/core/query.ts#toSummary", "src/core/tickets.ts#loadTicket"],
  law: {
    statement:
      "For every ticket in a list, its title, column, rank, tags, revision, holder and stale mark are the same as when you open that ticket.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. RFC-0004 §4 for the fields.",
    limits:
      "What a rank should be is owned by ranks.oracle.ts. The ticket does not change between the list and opening it.",
  },
  histories: histories(43),
  resolve,
  model,
  reached,
  driver,
  check: (_plan, trace, expected) => {
    const crash = differs("crash", "details", seen(trace, "crash"), undefined);
    if (crash) return crash;
    const opened = seen(trace, "opened") as readonly Shown[];
    return (
      differs(
        "opened",
        "details",
        opened.map(({ ticket: _ticket, rank: _rank, ...facts }) => facts),
        opened.map((t) => expected.facts[t.ticket]),
      ) ??
      differs("pages", "details", shownIn(trace), opened) ??
      pass
    );
  },
  calibrations: (
    [
      ["title", { title: "" }],
      ["column", { column: "elsewhere" }],
      ["rank", { rank: "0" }],
      ["tags", { tags: ["other"] }],
      ["revision", { rev: 0 }],
      ["holder", { holder: "nobody" }],
      ["stale mark", { stale: "unknown" }],
    ] as const
  ).map(([field, wrong]) => ({
    name: `a wrong ${field}`,
    law: "details",
    history: { fixed: "the whole mixed board" },
    corrupt: (trace: Trace) =>
      onPages(trace, (pages) =>
        pages.map((page) => ({
          ...page,
          tickets: page.tickets.map((t) => ({ ...t, ...wrong }) as Shown),
        })),
      ),
  })),
});

oracleProperty({
  id: "list-complete-paging",
  owns: [
    "src/core/query.ts#list",
    "src/core/query.ts#read",
    "src/core/query.ts#encodeCursor",
  ],
  law: {
    statement:
      "For every page size, following the cursors gives every matching ticket once, in board order, and only the last page has no cursor.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR22a.",
    limits:
      "Page sizes 1 to 6 and the default of 50. Archived tickets come by ticket number. Nothing changes while the pages are read.",
  },
  histories: histories(47),
  resolve,
  model,
  reached,
  driver,
  check: (plan, trace, expected) => {
    const crash = differs(
      "crash",
      "complete paging",
      seen(trace, "crash"),
      undefined,
    );
    if (crash) return crash;
    const pages = seen(trace, "pages") as readonly Page[];
    const size = plan.limit ?? 50;
    const count = Math.max(1, Math.ceil(expected.answer.length / size));
    return (
      differs(
        "pages",
        "complete paging",
        pages.map((p) => ({
          tickets: p.tickets.map((t) => t.ticket),
          last: p.last,
        })),
        Array.from({ length: count }, (_, i) => ({
          tickets: expected.answer.slice(i * size, (i + 1) * size),
          last: i === count - 1,
        })),
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: "a page is lost",
      law: "complete paging",
      history: { fixed: "the whole mixed board" },
      corrupt: (trace) => onPages(trace, (pages) => pages.slice(1)),
    },
    {
      name: "a page comes in the opposite order",
      law: "complete paging",
      history: { fixed: "the whole mixed board" },
      corrupt: (trace) =>
        onPages(trace, (pages) =>
          pages.map((p) => ({ ...p, tickets: p.tickets.toReversed() })),
        ),
    },
    {
      name: "the last page is followed by an empty one",
      law: "complete paging",
      history: { fixed: "the whole mixed board" },
      corrupt: (trace) =>
        onPages(trace, (pages) => [
          ...pages.map((p) => ({ ...p, last: false })),
          { tickets: [], last: true },
        ]),
    },
  ],
});

// ---------------------------------------------------------------------------
// Cursors: histories, model and driver
// ---------------------------------------------------------------------------

const EDITS = ["replace", "remove", "insert", "swap", "cut"] as const;
const CURSOR_LETTERS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~ ";

/** One copying mistake. The numbers pick a place and a letter (`pick % length`). */
interface Edit {
  readonly op: (typeof EDITS)[number];
  readonly at: number;
  readonly letter: number;
}

type Use =
  /** The same mistakes, tried from every place in the cursor, each with another letter. */
  | { readonly kind: "damage"; readonly edits: readonly Edit[] }
  /** Some text, or another value, that is not a cursor of this list. */
  | { readonly kind: "text"; readonly text: unknown }
  | { readonly kind: "other filters"; readonly filter: Filter }
  /** The same filters, written another way. */
  | { readonly kind: "rewritten" }
  | { readonly kind: "other board" };

interface CursorHistory {
  readonly list: History;
  readonly use: Use;
}

interface CursorPlan {
  readonly list: Plan;
  readonly use: Use;
}

const damage = (
  cursor: string,
  edits: readonly Edit[],
  shift: number,
): string =>
  edits.reduce((text, { op, at, letter }) => {
    const i = (at + shift) % (text.length + 1);
    const head = text.slice(0, i);
    const tail = text.slice(i);
    const typed = CURSOR_LETTERS[
      (letter + shift) % CURSOR_LETTERS.length
    ] as string;
    if (op === "cut") return head;
    if (op === "insert") return head + typed + tail;
    if (op === "remove") return head + tail.slice(1);
    if (op === "replace") return head + typed + tail.slice(1);
    return head + tail.slice(1, 2) + tail.slice(0, 1) + tail.slice(2);
  }, cursor);

/** What a filter asks for, however it is written (RFC-0004 §4, OQ-13). */
const meaning = (f: Filter): string =>
  JSON.stringify({
    ...f,
    tags: f.tags?.length ? TAGS.filter((t) => f.tags?.includes(t)) : null,
    has_link: f.has_link?.length
      ? LINK_NAMES.filter((n) => f.has_link?.includes(n))
      : null,
    no_link: f.no_link?.length
      ? LINK_NAMES.filter((n) => f.no_link?.includes(n))
      : null,
  });

const twice = <T>(values: readonly T[] | null): T[] =>
  values === null ? [] : [...values.toReversed(), ...values];

/** The same question in other words: reversed, repeated, in capitals, or spelled out. */
const rewritten = (f: Filter, limit: number | null): QueryListInput => ({
  ...inputOf(f, limit),
  archived: f.archived,
  tags: twice(f.tags).map((tag) => tag.toUpperCase()),
  has_link: twice(f.has_link),
  no_link: twice(f.no_link),
});

interface CursorExpected {
  readonly hasCursor: boolean;
  /** Whether the call asks for the list the cursor came from. */
  readonly sameList: boolean;
  readonly nextPage: readonly number[];
}

const cursorModel = ({ list, use }: CursorPlan): CursorExpected => {
  const { answer } = model(list);
  const size = list.limit ?? 50;
  return {
    hasCursor: answer.length > size,
    sameList:
      use.kind !== "other board" &&
      (use.kind !== "other filters" ||
        meaning(use.filter) === meaning(list.filter)),
    nextPage: answer.slice(size, 2 * size),
  };
};

const cursorDriver = (
  { list, use }: CursorPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const ids = yield* setUp(list);
      const query = yield* Query;
      const input = inputOf(list.filter, list.limit);
      const { board, next_cursor: cursor }: QueryListResult =
        yield* query.list(input);
      observe("has cursor", cursor !== undefined);
      if (cursor === undefined) return;
      let next: QueryListInput = { ...input, board };
      let texts: readonly unknown[] = [cursor];
      if (use.kind === "damage")
        texts = Array.from({ length: cursor.length + 1 }, (_, shift) =>
          damage(cursor, use.edits, shift),
        );
      if (use.kind === "text") texts = [use.text];
      if (use.kind === "other filters")
        next = { ...inputOf(use.filter, list.limit), board };
      if (use.kind === "rewritten")
        next = {
          ...rewritten(list.filter, list.limit),
          board: board.toLowerCase(),
        };
      if (use.kind === "other board") {
        const boards = yield* Boards;
        const { board_id } = yield* boards.create({ name: "Another Board" });
        // The same link types, so that the cursor is all that is wrong.
        yield* boards.addRelType({
          board: board_id,
          id: "relates",
          inverse: "relates",
        });
        next = { ...input, board: board_id };
      }
      /** Every different answer, for the cursor as given and for any other text. */
      const answers = { given: new Set<string>(), other: new Set<string>() };
      for (const text of new Set(texts)) {
        const answer = yield* Effect.match(
          query.list({ ...next, cursor: text as string }),
          {
            onSuccess: (page) => ({
              shown: page.tickets.map((t) => ids.indexOf(t.id)),
            }),
            onFailure: (error: { code?: string; _tag: string }) => ({
              refused: error.code ?? error._tag,
            }),
          },
        );
        answers[text === cursor ? "given" : "other"].add(
          JSON.stringify(answer),
        );
      }
      observe("given", [...answers.given]);
      observe("other", [...answers.other]);
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// Cursors: the oracle
// ---------------------------------------------------------------------------

const CURSOR_LAW = "cursors";

const cursorOf = (use: Use, filter: Partial<Filter> = {}): CursorHistory => ({
  list: mixed(filter, 2),
  use,
});

const edit = (op: Edit["op"], at: number, letter = 0): Edit => ({
  op,
  at,
  letter,
});

const NOT_TEXT: readonly unknown[] = [5, null, true];

/** A cursor in the format used before 2026-12-23, for the whole board. */
const oldCursor = (archived: boolean, after: number): string =>
  Buffer.from(
    JSON.stringify({
      v: 2,
      board: "OB1",
      column: null,
      tags: null,
      claimed: null,
      stale: null,
      archived,
      has_link: null,
      no_link: null,
      read_to: [],
      after,
    }),
  ).toString("base64url");

const CURSOR_STATES = [
  "a damaged cursor",
  "other text",
  "other filters",
  "the same filters, rewritten",
  "another board",
  "an archived list",
] as const;

/** Boards that nearly always have a second page, because the law starts there. */
const pagedArb: fc.Arbitrary<History> = fc.record<History>({
  ...historyShape,
  tickets: fc.array(ticketArb, { minLength: 8, maxLength: 24 }),
  filter: fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({ archived: fc.boolean() }).map(
        ({ archived }): Filter => ({ ...NO_FILTER, archived }),
        (f) => ({ archived: (f as Filter).archived }),
      ),
    },
    { weight: 1, arbitrary: filterArb },
  ),
  limit: fc.integer({ min: 1, max: 2 }),
});

oracleProperty({
  id: "list-cursors",
  owns: ["src/core/query.ts#encodeCursor", "src/core/query.ts#decodeCursor"],
  law: {
    statement:
      "For every cursor that was damaged, or that came from another board or other filters, the list refuses it with invalid_input. The same filters written another way still work.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23: a mistyped cursor that shows a wrong page is a bug, and the cursor carries a short check code. PRD FR22a; OQ-13 for the error.",
    limits:
      "The check code has 32 bits, so about one damaged cursor in four billion could pass. It finds mistakes and does not stop somebody who works out a matching code. Another page size with the same cursor is not checked.",
  },
  histories: {
    arbitrary: fc.record<CursorHistory>({
      list: pagedArb,
      use: fc.oneof(
        {
          weight: 4,
          arbitrary: fc.record({
            kind: fc.constant("damage" as const),
            edits: fc.array(
              fc.record<Edit>({
                op: fc.constantFrom<Edit["op"][]>(...EDITS),
                at: fc.nat({ max: 300 }),
                letter: fc.nat({ max: CURSOR_LETTERS.length - 1 }),
              }),
              { minLength: 1, maxLength: 2 },
            ),
          }),
        },
        {
          weight: 1,
          arbitrary: fc.record({
            kind: fc.constant("text" as const),
            text: fc.oneof(
              { weight: 4, arbitrary: fc.string() },
              { weight: 1, arbitrary: fc.constantFrom(...NOT_TEXT) },
            ),
          }),
        },
        {
          weight: 2,
          arbitrary: fc.record({
            kind: fc.constant("other filters" as const),
            filter: filterArb,
          }),
        },
        {
          weight: 1,
          arbitrary: fc.record({ kind: fc.constant("rewritten" as const) }),
        },
        {
          weight: 1,
          arbitrary: fc.record({ kind: fc.constant("other board" as const) }),
        },
      ),
    }),
    runs: 60,
    fixedSeeds: [59],
    states: [...CURSOR_STATES],
    constructed: [
      ...[false, true].flatMap((archived) =>
        EDITS.map((op, k) => ({
          name: `${op} at every place, ${archived ? "archived" : "active"}`,
          enters: [
            "a damaged cursor",
            ...(archived ? ["an archived list"] : []),
          ],
          build: (): CursorHistory =>
            cursorOf(
              { kind: "damage", edits: [edit(op, 0, 34 + k)] },
              { archived },
            ),
        })),
      ),
      ...[false, true].flatMap((archived) =>
        [1, 1e300].map((after) => ({
          name: `an old ${archived ? "archived" : "active"} cursor, after ${after}`,
          enters: ["other text", ...(archived ? ["an archived list"] : [])],
          build: (): CursorHistory =>
            cursorOf(
              { kind: "text", text: oldCursor(archived, after) },
              { archived },
            ),
        })),
      ),
      ...["", " ", "!!", "null", "bnVsbA", "W10", ...NOT_TEXT].map((text) => ({
        name: `the value ${JSON.stringify(text)}`,
        enters: ["other text"],
        build: (): CursorHistory => cursorOf({ kind: "text", text }),
      })),
      ...FILTERED.filter(
        (filter) => filtersOf({ ...NO_FILTER, ...filter }).length > 0,
      ).map((filter) => ({
        name: `from the whole board to ${JSON.stringify(filter)}`,
        enters: ["other filters"],
        build: (): CursorHistory =>
          cursorOf({
            kind: "other filters",
            filter: { ...NO_FILTER, ...filter },
          }),
      })),
      // Each filter from one value to another one.
      ...(
        [
          [{ column: "backlog" }, { column: "todo" }],
          [{ column: "todo" }, { column: "backlog" }],
          [{ tags: ["a"] }, { tags: ["b"] }],
          [{ claimed: true }, { claimed: false }],
          [{ claimed: false }, { claimed: true }],
          [{ stale: true }, { stale: false }],
          [{ stale: false }, { stale: true }],
          [{ has_link: ["blocks"] }, { has_link: ["is-blocked-by"] }],
          [{ no_link: ["blocks"] }, { no_link: ["relates"] }],
          [{ archived: true }, { archived: false }],
        ] as const satisfies ReadonlyArray<
          readonly [Partial<Filter>, Partial<Filter>]
        >
      ).map(([from, to]) => ({
        name: `from ${JSON.stringify(from)} to ${JSON.stringify(to)}`,
        enters: ["other filters"],
        build: (): CursorHistory => ({
          list: mixed(from, 1),
          use: { kind: "other filters", filter: { ...NO_FILTER, ...to } },
        }),
      })),
      {
        name: "from one tag to two",
        enters: ["other filters"],
        build: (): CursorHistory =>
          cursorOf(
            {
              kind: "other filters",
              filter: { ...NO_FILTER, tags: ["a", "b"] },
            },
            { tags: ["a"] },
          ),
      },
      {
        name: "from has_link to no_link",
        enters: ["other filters"],
        build: (): CursorHistory =>
          cursorOf(
            {
              kind: "other filters",
              filter: { ...NO_FILTER, no_link: ["blocks"] },
            },
            { has_link: ["blocks"] },
          ),
      },
      ...[
        {},
        { tags: ["a", "b"] },
        { no_link: ["blocks", "relates"] as const },
        { archived: true },
      ].map((filter) => ({
        name: `the same filters in other words, ${JSON.stringify(filter)}`,
        enters: ["the same filters, rewritten"],
        build: (): CursorHistory => cursorOf({ kind: "rewritten" }, filter),
      })),
      {
        name: "a cursor on another board",
        enters: ["another board"],
        build: (): CursorHistory => cursorOf({ kind: "other board" }),
      },
      {
        name: "a cursor on another board, with a link filter",
        enters: ["another board"],
        build: (): CursorHistory =>
          cursorOf({ kind: "other board" }, { no_link: ["relates"] }),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "a letter too many",
        history: cursorOf({
          kind: "damage",
          edits: [edit("insert", 4, 30)],
        }),
      },
      { name: "rewritten", history: cursorOf({ kind: "rewritten" }) },
    ],
  },
  resolve: ({ list, use }): CursorPlan => ({ list: resolve(list), use }),
  model: cursorModel,
  reached: (plan, trace) => {
    if (seen(trace, "has cursor") !== true) return [];
    const { use, list } = plan;
    const archived = list.filter.archived ? ["an archived list"] : [];
    if (use.kind === "damage") return ["a damaged cursor", ...archived];
    if (use.kind === "text") return ["other text", ...archived];
    if (use.kind === "rewritten")
      return ["the same filters, rewritten", ...archived];
    if (use.kind === "other board") return ["another board", ...archived];
    return meaning(use.filter) === meaning(list.filter)
      ? archived
      : ["other filters", ...archived];
  },
  driver: cursorDriver,
  check: (_plan, trace, { hasCursor, sameList, nextPage }) => {
    const broken =
      differs("crash", CURSOR_LAW, seen(trace, "crash"), undefined) ??
      differs("has cursor", CURSOR_LAW, seen(trace, "has cursor"), hasCursor);
    if (broken) return broken;
    if (!hasCursor) return pass;
    const refused = JSON.stringify({ refused: "invalid_input" });
    const works = JSON.stringify({ shown: nextPage });
    const wrong = (checkpoint: "given" | "other", allowed: string) =>
      differs(
        checkpoint,
        CURSOR_LAW,
        (seen(trace, checkpoint) as string[]).filter((a) => a !== allowed),
        [],
      );
    return (
      wrong("given", sameList ? works : refused) ??
      wrong("other", refused) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a damaged cursor shows a page",
      law: CURSOR_LAW,
      history: { fixed: "a letter too many" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "other"
            ? { ...o, value: [JSON.stringify({ shown: [0, 1] })] }
            : o,
        ),
    },
    {
      name: "the same filters are refused",
      law: CURSOR_LAW,
      history: { fixed: "rewritten" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "given"
            ? { ...o, value: [JSON.stringify({ refused: "invalid_input" })] }
            : o,
        ),
    },
  ],
});
