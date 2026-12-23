/**
 * This oracle owns three promises about one list of tickets on a board that
 * does not change: it shows only what was asked for, it says about each ticket
 * what opening that ticket says, and its pages together are the whole answer.
 * It owns `list`, `toSummary`, `canonicalTags`, `resolveLinkTypes` and
 * `encodeCursor` in `src/core/query.ts`.
 *
 * ```ts
 * list({ tags: ["a", "b"], claimed: false }) // → tickets tagged a or b that nobody holds
 * list({ has_link: ["blocks"], no_link: ["relates"] }) // → tickets that block another and have no "relates" link
 * list({ limit: 3 }) // → 3 tickets and a `next_cursor`, until the last page, which has no cursor
 * list({}).tickets[0] // → the same title, column, rank, tags, rev, holder and stale mark as get({ id })
 * ```
 *
 * An agent picks its work from a list: free tickets, in a column, that nothing
 * blocks. A filter that is ignored hands it a ticket somebody holds, a wrong
 * mark in a summary does the same, and a page that ends too early hides work.
 * None of the three gives an error.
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
 * The model keeps a plain board: one list of tickets per column, top to bottom,
 * and for each ticket its tags, claim, links and number of edits. A filter is a
 * question asked of one ticket, and board order is the columns read one after
 * another. It knows nothing of ranks, queries or cursors. For the details, both
 * answers come from the real code, so the check also compares the opened ticket
 * with the model: two answers that are wrong in the same way do not pass. Only
 * the rank has no model here; `ranks.oracle.ts` owns it.
 *
 * Limits: one board, and no change while the list is read (`paging.oracle.ts`
 * owns that). Refused input is not checked: a page size outside 1 to 200, an
 * unknown column or link type, and a cursor used with other filters.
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

const driver = (
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const boards = yield* Boards;
      const tickets = yield* Tickets;
      const claims = yield* Claims;
      const links = yield* Links;
      const query = yield* Query;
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
          yield* tickets.update({
            id: id(ticket),
            title: titleOf(ticket, edit),
          });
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

      const f = plan.filter;
      const input: QueryListInput = {
        ...(f.archived ? { archived: true } : {}),
        ...(f.column === null ? {} : { column: f.column }),
        ...(f.tags === null ? {} : { tags: f.tags }),
        ...(f.claimed === null ? {} : { claimed: f.claimed }),
        ...(f.stale === null ? {} : { stale: f.stale }),
        ...(f.has_link === null ? {} : { has_link: f.has_link }),
        ...(f.no_link === null ? {} : { no_link: f.no_link }),
        ...(plan.limit === null ? {} : { limit: plan.limit }),
      };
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
          id: id(ticket),
        });
        opened.push({
          ticket,
          title,
          column,
          rank,
          tags,
          rev,
          holder: claim?.holder ?? null,
          stale: claim?.stale ?? false,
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

const historyArb: fc.Arbitrary<History> = fc.record<History>({
  tickets: fc.array(
    fc.record<TicketSpec>({
      column: fc.constantFrom<Column[]>(...COLUMNS),
      tags: fc.subarray([...TAGS]),
      claim: fc.constantFrom<Claim[]>("none", "fresh", "stale"),
      archived: fc.boolean(),
      edits: fc.nat({ max: 2 }),
    }),
    { maxLength: 51 },
  ),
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
  filter: fc.record<Filter>({
    archived: fc.boolean(),
    column: maybe(fc.constantFrom<Column[]>(...COLUMNS)),
    tags: maybe(fc.subarray([...TAGS])),
    claimed: maybe(fc.boolean()),
    stale: maybe(fc.boolean()),
    has_link: maybe(fc.subarray([...LINK_NAMES])),
    no_link: maybe(fc.subarray([...LINK_NAMES])),
  }),
  limit: fc.oneof(
    { weight: 5, arbitrary: fc.integer({ min: 1, max: 6 }) },
    { weight: 1, arbitrary: fc.constant(null) },
  ),
});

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
  owns: ["src/core/query.ts#toSummary"],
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
  owns: ["src/core/query.ts#list", "src/core/query.ts#encodeCursor"],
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
