/**
 * This oracle owns the promise that a list can be read page by page while the
 * board changes: `Query.list` keeps accepting its own cursor, and no ticket is
 * lost or shown twice because something else changed. It owns
 * `list`, `read`, `toSummary` and `encodeCursor` in `src/core/query.ts`.
 *
 * ```ts
 * list({ limit }) // → the first page, and `next_cursor` when more tickets match
 * list({ limit, cursor }) // → never fails because the board changed since that cursor
 * // every page together → each ticket that was not moved, exactly once
 * list({ archived: true }) // → archived tickets by ticket number: 2, 3, 10, whatever their columns
 * ```
 *
 * Read page 1 of a board whose first column is `backlog`, then move `backlog` to
 * the end. No ticket moved, but a cursor that remembers "column 0, after this
 * rank" now points into another column: it skips the tickets at the top of the
 * new first column, and shows `backlog` again when it gets there.
 *
 * A ticket is touched when a call moves, archives or purges it, or removes the
 * column it is in. Every other ticket is untouched, whatever happens to its
 * column or to its neighbours: adding, renaming or reordering a column moves no
 * ticket.
 *
 * Changes between pages: for every change made between two pages, the cursor
 * still works, and every ticket that stays listed and was not itself moved
 * appears exactly once. Authority: PRD FR22a, which lets a cursor skip or repeat
 * only a ticket that moved, and Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-23: skipping or repeating tickets because a column changed is a bug.
 * When the law breaks, an agent that reads the whole board misses work, and
 * nothing tells it so.
 *
 * Archived list: for every archived list, tickets come in ticket number order,
 * whatever column they were in, and reading it page by page shows every ticket
 * that stays archived exactly once. Authority: Decision by Hermanet Lay (GitHub
 * hermanetlay), 2026-12-23: archived tickets have no order or rank of their own,
 * so the list uses the ticket number and ignores columns. Here even removing a
 * column touches nothing: its archived tickets stay archived.
 *
 * The model never predicts a page. From the plan alone it works out which
 * tickets match the view and are still untouched after each round of changes;
 * the check counts how often each of them appears over all pages. The driver
 * reads a page, makes the next round of changes, and goes on until there is no
 * cursor, so changes land early and late in the walk, and in columns that were
 * read, are being read, or are still to come.
 *
 * Limits: the order of active tickets, the size of a page, and what happens to
 * touched or new tickets are not checked. Views are the whole board or one filter
 * at a time, over active or archived tickets: a column, a tag, claimed, stale,
 * linked or unlinked. The column of a one-column view is never removed, because the
 * list then has no column to show. Refused cursors are not checked.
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
    yield* TestClock.setTime(Date.parse("2026-12-18T10:00:00Z"));
    yield* (yield* Boards).create({ name: "Oracle Board" });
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

const VIEWS = [
  "board",
  "column",
  "tag",
  "claimed",
  "stale",
  "linked",
  "unlinked",
] as const;
type View = (typeof VIEWS)[number];

const CHANGES = [
  "add column",
  "rename column",
  "reorder column",
  "remove column",
  "create",
  "move",
  "archive",
  "purge",
  "retitle",
] as const;
type ChangeKind = (typeof CHANGES)[number];

/** Numbers pick from what exists at that point (`pick % length`). */
interface Change {
  readonly kind: ChangeKind;
  readonly column: number;
  readonly ticket: number;
  /** A column position, or the column to move to. */
  readonly target: number;
}

interface History {
  readonly view: View;
  /** Whether the list asks for archived tickets instead of active ones. */
  readonly archived: boolean;
  readonly limit: number;
  /** Tickets in backlog, todo and review. */
  readonly sizes: readonly [number, number, number];
  /** One round of changes after each page. */
  readonly rounds: ReadonlyArray<readonly Change[]>;
}

type Call =
  | {
      readonly kind: "add column";
      readonly name: string;
      readonly position: number;
    }
  | {
      readonly kind: "rename column";
      readonly column: string;
      readonly name: string;
    }
  | {
      readonly kind: "reorder column";
      readonly column: string;
      readonly position: number;
    }
  | {
      readonly kind: "remove column";
      readonly column: string;
      readonly to: string;
      readonly tickets: readonly number[];
    }
  | {
      readonly kind: "create";
      readonly ticket: number;
      readonly column: string;
    }
  | { readonly kind: "move"; readonly ticket: number; readonly column: string }
  | { readonly kind: "archive" | "purge" | "retitle"; readonly ticket: number };

interface Plan {
  readonly view: View;
  readonly archived: boolean;
  readonly limit: number;
  /** The column of each ticket at the start, by ticket number. */
  readonly start: readonly string[];
  readonly rounds: ReadonlyArray<readonly Call[]>;
}

const START_COLUMNS = ["backlog", "todo", "review"] as const;
const VIEW_COLUMN = "todo";

/** What each starting ticket is: spread so that every view has some. */
const isTagged = (ticket: number) => ticket % 2 === 0;
const isClaimed = (ticket: number) => ticket % 3 !== 1;
const isLinked = (ticket: number) => ticket % 4 < 2;
const isArchived = (plan: Pick<Plan, "archived">, ticket: number) =>
  plan.archived ? ticket % 4 !== 3 : ticket % 5 === 4;

const resolve = (h: History): Plan => {
  const start = h.sizes.flatMap((n, i) =>
    Array.from({ length: n }, () => START_COLUMNS[i] as string),
  );
  // All columns of a new board, in order, so that positions are real ones.
  const columns = ["backlog", "todo", "in-progress", "review", "done"];
  const home = new Map(start.map((column, ticket) => [ticket, column]));
  const archived = new Set(
    start.map((_, ticket) => ticket).filter((t) => isArchived(h, t)),
  );
  let nextName = 1;
  let nextTicket = start.length;
  const resolveChange = (change: Change): Call | null => {
    const column = columns[change.column % columns.length] as string;
    const to = columns[change.target % columns.length] as string;
    const active = [...home.keys()].filter((t) => !archived.has(t));
    const ticket = active[change.ticket % active.length];
    switch (change.kind) {
      case "add column": {
        const name = `x${nextName++}`;
        const position = change.target % (columns.length + 1);
        columns.splice(position, 0, name);
        return { kind: "add column", name, position };
      }
      case "rename column":
        return { kind: "rename column", column, name: `Name ${nextName++}` };
      case "reorder column": {
        const position = change.target % columns.length;
        columns.splice(columns.indexOf(column), 1);
        columns.splice(position, 0, column);
        return { kind: "reorder column", column, position };
      }
      case "remove column": {
        if (to === column) return null;
        if (h.view === "column" && column === VIEW_COLUMN) return null;
        const tickets = [...home].filter(([, c]) => c === column);
        for (const [t] of tickets) home.set(t, to);
        columns.splice(columns.indexOf(column), 1);
        return {
          kind: "remove column",
          column,
          to,
          tickets: tickets.map(([t]) => t),
        };
      }
      case "create": {
        const made = nextTicket++;
        home.set(made, column);
        return { kind: "create", ticket: made, column };
      }
      case "move":
        if (ticket === undefined) return null;
        home.set(ticket, to);
        return { kind: "move", ticket, column: to };
      case "archive":
        if (ticket === undefined) return null;
        archived.add(ticket);
        return { kind: "archive", ticket };
      case "purge":
        if (ticket === undefined) return null;
        home.delete(ticket);
        return { kind: "purge", ticket };
      case "retitle":
        return ticket === undefined ? null : { kind: "retitle", ticket };
    }
  };
  return {
    view: h.view,
    archived: h.archived,
    limit: h.limit,
    start,
    rounds: h.rounds.map((round) =>
      round.map(resolveChange).filter((call) => call !== null),
    ),
  };
};

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

const matches = (plan: Plan, ticket: number): boolean => {
  if (isArchived(plan, ticket) !== plan.archived) return false;
  if (plan.view === "column") return plan.start[ticket] === VIEW_COLUMN;
  if (plan.view === "tag") return isTagged(ticket);
  // Every claim is an hour old when the walk starts, so every claim is stale.
  if (plan.view === "claimed" || plan.view === "stale")
    return isClaimed(ticket);
  // Archived tickets have no links (RFC-0002 §3).
  if (plan.view === "linked") return !plan.archived && isLinked(ticket);
  if (plan.view === "unlinked") return plan.archived || !isLinked(ticket);
  return true;
};

/** The tickets a call touches (PRD FR22a: only a ticket that moved may be skipped or repeated). */
const touches = (call: Call): readonly number[] => {
  if (call.kind === "remove column") return call.tickets;
  if (call.kind === "move" || call.kind === "archive" || call.kind === "purge")
    return [call.ticket];
  return [];
};

/** A ticket whose column is removed into `done` loses its claim there, archived or not. */
const unclaimedBy = (plan: Plan, call: Call): readonly number[] =>
  (plan.view === "claimed" || plan.view === "stale") &&
  call.kind === "remove column" &&
  call.to === "done"
    ? call.tickets
    : [];

/** The tickets owed exactly once, after 0, 1, 2, … rounds of changes. */
const owedAfter = (
  plan: Plan,
  touches: (call: Call) => readonly number[],
): number[][] => {
  let owed = plan.start.map((_, t) => t).filter((t) => matches(plan, t));
  const after = [owed];
  for (const round of plan.rounds) {
    const touched = new Set(round.flatMap(touches));
    owed = owed.filter((t) => !touched.has(t));
    after.push(owed);
  }
  return after;
};

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const changeArb: fc.Arbitrary<Change> = fc.record<Change>({
  kind: fc.constantFrom<ChangeKind[]>(...CHANGES),
  column: fc.nat({ max: 6 }),
  ticket: fc.nat({ max: 20 }),
  target: fc.nat({ max: 6 }),
});

const historyArb: fc.Arbitrary<History> = fc.record<History>({
  view: fc.constantFrom<View[]>(...VIEWS),
  archived: fc.boolean(),
  limit: fc.integer({ min: 1, max: 6 }),
  sizes: fc.tuple(fc.nat({ max: 6 }), fc.nat({ max: 6 }), fc.nat({ max: 6 })),
  rounds: fc.array(fc.array(changeArb, { maxLength: 3 }), { maxLength: 6 }),
});

const change = (
  kind: ChangeKind,
  column = 0,
  target = 0,
  ticket = 0,
): Change => ({ kind, column, target, ticket });

const walk = (
  view: View,
  limit: number,
  ...rounds: ReadonlyArray<readonly Change[]>
): History => ({ view, archived: false, limit, sizes: [4, 4, 4], rounds });

const archivedWalk = (...args: Parameters<typeof walk>): History => ({
  ...walk(...args),
  archived: true,
});

/** More pages than any generated board can fill. */
const MAX_PAGES = 100;

/** The changes that were really made: a walk can end before the last round. */
const reached = (plan: Plan, trace: Trace): string[] => {
  const pages = seen(trace, "pages");
  const rounds = Array.isArray(pages)
    ? plan.rounds.slice(0, pages.length - 1)
    : [];
  const out: string[] = rounds.flat().map((call) => call.kind);
  if (rounds.length >= 3) out.push("three rounds of changes");
  return [...new Set(out)];
};

/** Reads a list to its end, with one round of changes after each page. */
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
      for (const [ticket, column] of plan.start.entries()) {
        const { id } = yield* tickets.create({
          title: `Ticket ${ticket}`,
          column,
          ...(isTagged(ticket) ? { tags: ["even"] } : {}),
        });
        ids[ticket] = id;
        if (isClaimed(ticket)) yield* claims.claim({ id, holder: "agent" });
        if (isArchived(plan, ticket)) yield* tickets.archive({ id });
      }
      if (plan.view === "linked" || plan.view === "unlinked") {
        // Links go to one extra ticket that no change picks, so that a change
        // to one ticket never changes whether another one is linked. Archived
        // tickets have no links (RFC-0002 §3).
        const hub = yield* tickets.create({ title: "Hub", column: "done" });
        for (const [ticket, id] of ids.entries())
          if (isLinked(ticket) && !isArchived(plan, ticket))
            yield* links.link({ from: id, type: "blocks", to: hub.id });
      }
      yield* TestClock.adjust("1 hour");
      const call = (c: Call): Run<unknown> => {
        switch (c.kind) {
          case "add column":
            return boards.addColumn({ name: c.name, position: c.position });
          case "rename column":
            return boards.renameColumn({ column: c.column, name: c.name });
          case "reorder column":
            return boards.reorderColumn({
              column: c.column,
              position: c.position,
            });
          case "remove column":
            return boards.removeColumn({ column: c.column, move_to: c.to });
          case "create":
            return Effect.map(
              tickets.create({ title: "New", column: c.column }),
              (made) => {
                ids[c.ticket] = made.id;
              },
            );
          case "move":
            return tickets.move({
              id: ids[c.ticket] as string,
              column: c.column,
            });
          case "archive":
            return tickets.archive({ id: ids[c.ticket] as string });
          case "purge":
            return tickets.purge({ id: ids[c.ticket] as string });
          case "retitle":
            return tickets.update({
              id: ids[c.ticket] as string,
              title: "Retitled",
            });
        }
      };
      const filter: QueryListInput = {
        board: {},
        column: { column: VIEW_COLUMN },
        tag: { tags: ["even"] },
        claimed: { claimed: true },
        stale: { stale: true },
        linked: { has_link: ["blocks"] },
        unlinked: { no_link: ["blocks"] },
      }[plan.view];
      const pages: number[][] = [];
      let cursor: string | undefined;
      do {
        const page: QueryListResult = yield* query.list({
          ...filter,
          archived: plan.archived,
          limit: plan.limit,
          ...(cursor === undefined ? {} : { cursor }),
        });
        pages.push(page.tickets.map((t) => ids.indexOf(t.id)));
        cursor = page.next_cursor;
        if (cursor !== undefined)
          for (const c of plan.rounds[pages.length - 1] ?? []) yield* call(c);
      } while (cursor !== undefined && pages.length < MAX_PAGES);
      observe("pages", pages);
      observe("ended", cursor === undefined);
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

/** The walk ended without an error and showed every owed ticket exactly once. */
const exactlyOnce = (
  law: string,
  plan: Plan,
  trace: Trace,
  owedBy: readonly number[][],
) => {
  const broken =
    differs("crash", law, seen(trace, "crash"), undefined) ??
    differs("ended", law, seen(trace, "ended"), true);
  if (broken) return broken;
  const pages = seen(trace, "pages") as number[][];
  const shown = pages.flat();
  const owed = owedBy[
    Math.min(pages.length - 1, plan.rounds.length)
  ] as number[];
  const times = (n: (count: number) => boolean) =>
    owed.filter((t) => n(shown.filter((s) => s === t).length));
  return differs(
    "pages",
    law,
    { missing: times((n) => n === 0), repeated: times((n) => n > 1) },
    { missing: [], repeated: [] },
  );
};

oracleProperty({
  id: "paging-changes-between-pages",
  owns: [
    "src/core/query.ts#list",
    "src/core/query.ts#read",
    "src/core/query.ts#toSummary",
    "src/core/query.ts#encodeCursor",
  ],
  law: {
    statement:
      "For every change made between two pages, the cursor still works, and every ticket that stays listed and was not itself moved appears exactly once.",
    authority:
      "PRD FR22a. Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23: skipping or repeating tickets because a column changed is a bug.",
    limits:
      "The order of the tickets, the page size, refused cursors, and what happens to touched or new tickets are not checked. Each view uses at most one filter. The column of a one-column view is never removed.",
  },
  histories: {
    arbitrary: historyArb,
    runs: 60,
    fixedSeeds: [31],
    states: [...CHANGES, "three rounds of changes"],
    constructed: [
      {
        name: "the column being read moves to the end",
        enters: ["reorder column"],
        build: (): History =>
          walk("board", 2, [change("reorder column", 0, 4)]),
      },
      {
        name: "a column that is still to come moves to the front",
        enters: ["reorder column"],
        build: (): History =>
          walk("board", 5, [change("reorder column", 3, 0)]),
      },
      {
        name: "a column is added in front",
        enters: ["add column"],
        build: (): History => walk("board", 3, [change("add column", 0, 0)]),
      },
      {
        name: "a column that was read is removed into the last one",
        enters: ["remove column"],
        build: (): History => walk("board", 5, [change("remove column", 0, 3)]),
      },
      {
        name: "the column being read is removed into a later one",
        enters: ["remove column"],
        build: (): History => walk("board", 2, [change("remove column", 0, 1)]),
      },
      {
        name: "columns change places three times while they are read",
        enters: ["reorder column", "three rounds of changes"],
        build: (): History =>
          walk(
            "board",
            2,
            [change("reorder column", 0, 4)],
            [change("reorder column", 0, 4)],
            [change("reorder column", 4, 0)],
          ),
      },
      {
        name: "tickets are created, moved, archived, purged and retitled",
        enters: ["create", "move", "archive", "purge", "retitle"],
        build: (): History =>
          walk(
            "board",
            2,
            [change("create"), change("move", 0, 3, 1)],
            [change("archive", 0, 0, 2), change("purge", 0, 0, 3)],
            [change("retitle", 0, 0, 1)],
          ),
      },
      {
        name: "a column is renamed",
        enters: ["rename column"],
        build: (): History => walk("tag", 1, [change("rename column", 0)]),
      },
      {
        name: "the column being read moves to the end of an archived list",
        enters: ["reorder column"],
        build: (): History =>
          archivedWalk("board", 2, [change("reorder column", 0, 4)]),
      },
      ...(["claimed", "stale", "linked", "unlinked"] as const).map((view) => ({
        name: `the column being read moves to the end of a ${view} list`,
        enters: ["reorder column"],
        build: (): History => walk(view, 1, [change("reorder column", 0, 4)]),
      })),
      {
        name: "the only column in view moves",
        enters: ["reorder column"],
        build: (): History =>
          walk("column", 1, [change("reorder column", 1, 4)]),
      },
    ],
    bases: 1,
    fixed: [{ name: "nothing changes", history: walk("board", 2) }],
  },
  resolve,
  model: (plan) => owedAfter(plan, touches),
  reached,
  driver,
  check: (plan, trace, owed) =>
    exactlyOnce("changes between pages", plan, trace, owed) ?? pass,
  calibrations: [
    {
      name: "a page is lost",
      law: "changes between pages",
      history: { fixed: "nothing changes" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "pages"
            ? { ...o, value: (o.value as number[][]).slice(1) }
            : o,
        ),
    },
    {
      name: "a page is shown twice",
      law: "changes between pages",
      history: { fixed: "nothing changes" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "pages"
            ? {
                ...o,
                value: [(o.value as number[][])[0], ...(o.value as number[][])],
              }
            : o,
        ),
    },
  ],
});

const ARCHIVED_LAW = "archived list";

oracleProperty({
  id: "paging-archived-list",
  owns: [
    "src/core/query.ts#list",
    "src/core/query.ts#read",
    "src/core/query.ts#toSummary",
    "src/core/query.ts#encodeCursor",
  ],
  law: {
    statement:
      "For every archived list, tickets come in ticket number order, whatever column they were in. Reading it page by page shows every ticket that stays archived exactly once.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23: archived tickets have no order or rank of their own; the list uses the ticket number and ignores columns.",
    limits:
      "The page size, refused cursors, and a ticket that is archived during the walk are not checked. Each view uses at most one other filter. The column of a one-column view is never removed.",
  },
  histories: {
    arbitrary: historyArb.map(
      (h): History => ({ ...h, archived: true }),
      (h) => h as History,
    ),
    runs: 60,
    fixedSeeds: [37],
    states: [
      ...CHANGES,
      "three rounds of changes",
      "10 or more tickets",
      "a filter",
    ],
    constructed: [
      ...(["claimed", "stale"] as const).map((view) => ({
        name: `${view}: a column is removed into the one that ends claims`,
        enters: ["remove column"],
        build: (): History =>
          archivedWalk(view, 1, [change("remove column", 3, 4)]),
      })),
      {
        name: "numbers with one and two digits",
        enters: ["10 or more tickets"],
        build: (): History => archivedWalk("board", 4),
      },
      {
        name: "the first column moves to the end",
        enters: ["reorder column"],
        build: (): History =>
          archivedWalk("board", 2, [change("reorder column", 0, 4)]),
      },
      {
        name: "a column is removed into one that was read, and back",
        enters: ["remove column"],
        build: (): History =>
          archivedWalk(
            "board",
            2,
            [change("remove column", 3, 0)],
            [change("remove column", 0, 1)],
          ),
      },
      {
        name: "everything else changes during the walk",
        enters: [
          "add column",
          "rename column",
          "create",
          "move",
          "purge",
          "retitle",
          "three rounds of changes",
        ],
        build: (): History =>
          archivedWalk(
            "board",
            2,
            [change("add column", 0, 0), change("rename column", 1)],
            [change("create"), change("move", 0, 3, 1)],
            [change("purge", 0, 0, 0), change("retitle", 0, 0, 0)],
          ),
      },
      {
        name: "tickets are archived during the walk",
        enters: ["archive"],
        build: (): History =>
          archivedWalk(
            "board",
            2,
            [change("archive", 0, 0, 0)],
            [change("archive", 0, 0, 1)],
          ),
      },
      ...VIEWS.filter((view) => view !== "board" && view !== "linked").map(
        (view) => ({
          name: `an archived ${view} list while columns move`,
          enters: ["a filter", "reorder column"],
          build: (): History =>
            archivedWalk(view, 1, [change("reorder column", 1, 4)]),
        }),
      ),
    ],
    bases: 1,
    fixed: [
      { name: "nothing changes", history: archivedWalk("board", 2) },
      {
        name: "no archived ticket has a link",
        history: archivedWalk("linked", 2),
      },
    ],
  },
  resolve,
  // Only purging or restoring takes a ticket out of this list; a removed
  // column takes its archived tickets elsewhere, but they stay archived.
  model: (plan) =>
    owedAfter(plan, (call) =>
      call.kind === "purge" ? [call.ticket] : unclaimedBy(plan, call),
    ),
  reached: (plan, trace) => [
    ...reached(plan, trace),
    ...(plan.start.length >= 10 ? ["10 or more tickets"] : []),
    ...(plan.view === "board" ? [] : ["a filter"]),
  ],
  driver,
  check: (plan, trace, owed) => {
    const lost = exactlyOnce(ARCHIVED_LAW, plan, trace, owed);
    if (lost) return lost;
    // Tickets are numbered as they are made, so their index is in number order.
    const shown = (seen(trace, "pages") as number[][]).flat();
    return (
      differs(
        "pages",
        ARCHIVED_LAW,
        shown,
        shown.toSorted((a, b) => a - b),
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: "the pages come in the opposite order",
      law: ARCHIVED_LAW,
      history: { fixed: "nothing changes" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "pages"
            ? { ...o, value: (o.value as number[][]).toReversed() }
            : o,
        ),
    },
    {
      name: "a page is lost",
      law: ARCHIVED_LAW,
      history: { fixed: "nothing changes" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "pages"
            ? { ...o, value: (o.value as number[][]).slice(1) }
            : o,
        ),
    },
  ],
});
