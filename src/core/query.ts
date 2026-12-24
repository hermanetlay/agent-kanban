import { createHash } from "node:crypto";
import { Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  getColumn,
  listArchivedTickets,
  listBoards,
  listColumns,
  listReltypes,
  listTickets,
} from "../queries/generated.ts";
import { Db } from "./db.ts";
import type { DbBusy, DbCorrupt } from "./errors.ts";
import {
  BoardNotFound,
  BoardRequired,
  ColumnNotFound,
  InvalidInput,
  ReltypeNotFound,
} from "./errors.ts";
import { nowIso } from "./time.ts";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export interface QueryListInput {
  readonly board?: string;
  readonly column?: string;
  readonly tags?: readonly string[];
  readonly claimed?: boolean;
  readonly stale?: boolean;
  readonly archived?: boolean;
  readonly has_link?: readonly string[];
  readonly no_link?: readonly string[];
  readonly limit?: number;
  readonly cursor?: string;
}

export interface TicketSummary {
  readonly id: string;
  readonly title: string;
  readonly column: string;
  readonly rank: string;
  readonly tags: string[];
  readonly rev: number;
  readonly holder: string | null;
  readonly stale: boolean;
}

export interface QueryListResult {
  readonly board: string;
  readonly tickets: TicketSummary[];
  readonly next_cursor?: string;
}

/** What can go wrong with a list. */
type QueryListError =
  | InvalidInput
  | BoardNotFound
  | BoardRequired
  | ColumnNotFound
  | ReltypeNotFound
  | DbBusy
  | DbCorrupt;

export interface QueryShape {
  /** One page, with `next_cursor` when more tickets match. */
  list: (
    input?: QueryListInput,
  ) => Effect.Effect<QueryListResult, QueryListError>;
  /** Every matching ticket, in one query. With `cursor`, every one after it. */
  listAll: (
    input?: Omit<QueryListInput, "limit">,
  ) => Effect.Effect<Omit<QueryListResult, "next_cursor">, QueryListError>;
}

/** Query: ticket listing (RFC-0003 §2). */
export class Query extends Context.Service<Query, QueryShape>()("kb/Query") {}

const boardRefs = (boards: readonly { id: string; name: string }[]) =>
  boards.map((b) => ({ id: b.id, name: b.name }));

/** FR2 board rule for queries: one board by default, several need a board. */
const resolveBoard = (board: string | undefined) =>
  Effect.gen(function* () {
    const boards = yield* effect(listBoards, {});
    const refs = boardRefs(boards);
    if (board !== undefined) {
      const wanted = board.toLowerCase();
      const found = boards.find((b) => b.id.toLowerCase() === wanted);
      if (found === undefined)
        return yield* new BoardNotFound({ boards: refs });
      return found;
    }
    if (boards.length === 0) return yield* new BoardNotFound({ boards: [] });
    if (boards.length > 1) return yield* new BoardRequired({ boards: refs });
    return boards[0] as { id: string; name: string };
  });

const requireColumn = (boardId: string, column: string | undefined) =>
  Effect.gen(function* () {
    if (column === undefined) return;
    const found = yield* effect(getColumn, { board_id: boardId, id: column });
    if (found === null) return yield* new ColumnNotFound({ column });
  });

/** Tags in one fixed order, so that the same filter always gives the same cursor. */
const canonicalTags = (tags: readonly string[] = []): string[] =>
  [...new Set(tags.map((t) => t.toLowerCase()))].sort();

type LinkSpec = { type: string; side: "from" | "to" | "both" };

/** Turns relationship-type names (either side of a pair) into link specs. */
const resolveLinkTypes = (boardId: string, names: readonly string[] = []) =>
  Effect.gen(function* () {
    const types = yield* effect(listReltypes, { board_id: boardId });
    const specs = new Map<string, LinkSpec>();
    for (const name of new Set(names)) {
      const byId = types.find((r) => r.id === name);
      const byInverse = types.find((r) => r.inverse === name);
      const found = byId ?? byInverse;
      if (found === undefined)
        return yield* new ReltypeNotFound({ type: name });
      const side: LinkSpec["side"] =
        found.inverse === found.id ? "both" : byId ? "from" : "to";
      specs.set(`${found.id}:${side}`, { type: found.id, side });
    }
    return [...specs.values()].sort((a, b) =>
      `${a.type}:${a.side}`.localeCompare(`${b.type}:${b.side}`),
    );
  });

/** The list a cursor belongs to: the board and the filters. */
interface CursorScope {
  readonly board: string;
  readonly column: string | null;
  readonly tags: string[];
  readonly claimed: boolean | null;
  readonly stale: boolean | null;
  readonly archived: boolean;
  readonly has_link: LinkSpec[];
  readonly no_link: LinkSpec[];
}

/** A filter for the query. An empty one leaves nothing out. */
const filter = (values: readonly unknown[]): string | null =>
  values.length > 0 ? JSON.stringify(values) : null;

/** Above every rank: the column has nothing left to show. */
const READ_TO_END = "~";

/**
 * A cursor is a check code and the place where the next page starts, such as
 * `1f0c9a3e.backlog_i_PB1-9` or `1f0c9a3e.4`. The code covers the list and the
 * place, so a cursor of another list or with a letter wrong is refused.
 */
const encodeCursor = (scope: CursorScope, place: string): string => {
  const code = createHash("sha256")
    .update(`${JSON.stringify(scope)} ${place}`)
    .digest("hex")
    .slice(0, 8);
  return `${code}.${place}`;
};

const decodeCursor = (
  cursor: string,
  scope: CursorScope,
): Effect.Effect<string, InvalidInput> => {
  // A caller without types may pass something else than text.
  const text = String(cursor);
  const place = text.slice(text.indexOf(".") + 1);
  return text === encodeCursor(scope, place)
    ? Effect.succeed(place)
    : Effect.fail(
        new InvalidInput({
          message:
            "The cursor doesn't belong to this list: it was changed, or the board or the filters are different. List again without a cursor.",
        }),
      );
};

type SummaryRow = Pick<
  listTickets.Row,
  | "id"
  | "title"
  | "column_id"
  | "rank"
  | "tags"
  | "rev"
  | "claim_holder"
  | "stale"
>;

const toSummary = (row: SummaryRow): TicketSummary => ({
  id: row.id,
  title: row.title,
  column: row.column_id,
  rank: row.rank,
  tags: row.tags,
  rev: row.rev,
  holder: row.claim_holder ?? null,
  stale: row.stale === 1,
});

/** The first `limit` tickets that match, or all of them when it is null. */
const read = (
  input: QueryListInput,
  limit: number | null,
): ReturnType<QueryShape["list"]> =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.read(
      Effect.gen(function* () {
        const board = yield* resolveBoard(input.board);
        yield* requireColumn(board.id, input.column);
        const archived = input.archived === true;
        const claimed =
          input.claimed === undefined ? null : input.claimed === true;
        const stale = input.stale === undefined ? null : input.stale === true;
        const tags = canonicalTags(input.tags);
        const hasLink = yield* resolveLinkTypes(board.id, input.has_link);
        const noLink = yield* resolveLinkTypes(board.id, input.no_link);
        const scope: CursorScope = {
          board: board.id,
          column: input.column ?? null,
          tags,
          claimed,
          stale,
          archived,
          has_link: hasLink,
          no_link: noLink,
        };
        const from =
          input.cursor === undefined
            ? null
            : yield* decodeCursor(input.cursor, scope);
        const params = {
          now: yield* nowIso,
          board_id: board.id,
          column_id: input.column ?? null,
          tags: filter(tags),
          claimed: claimed === null ? null : claimed ? 1 : 0,
          stale: stale === null ? null : stale ? 1 : 0,
          has_link: filter(hasLink),
          no_link: filter(noLink),
          // One more than asked for shows whether there is a next page.
          // SQLite takes a negative limit as no limit.
          limit: limit === null ? -1 : limit + 1,
        };
        /** The last ticket shown, if another page follows it. */
        const lastBeforeNext = <Row>(rows: readonly Row[]): Row | undefined =>
          limit !== null && rows.length > limit ? rows[limit - 1] : undefined;
        const page = (
          rows: readonly SummaryRow[],
          next?: string,
        ): QueryListResult => ({
          board: board.id,
          tickets: rows.slice(0, limit ?? undefined).map(toSummary),
          ...(next && { next_cursor: encodeCursor(scope, next) }),
        });

        if (archived) {
          const rows = yield* effect(listArchivedTickets, {
            ...params,
            after: Number(from),
          });
          const last = lastBeforeNext(rows);
          return page(rows, last && String(last.number));
        }
        // How far each column was read, by column ID. A single column position
        // would point into another column once columns are added, moved or removed.
        // None of the three parts can hold a "_" or a ".".
        const readTo = from?.split(".").map((part) => part.split("_")) ?? [];
        const rows = yield* effect(listTickets, {
          ...params,
          archived: 0,
          read_to: JSON.stringify(readTo),
        });
        const last = lastBeforeNext(rows);
        if (last === undefined) return page(rows);
        // The page ends inside one column. Those before it are finished; those
        // after it are where the last page left them, if they were read at all.
        const columns = yield* effect(listColumns, { board_id: board.id });
        const next = columns.flatMap((c) => {
          if (c.position < last.column_position)
            return [[c.id, READ_TO_END, ""]];
          if (c.id === last.column_id) return [[c.id, last.rank, last.id]];
          return readTo.filter(([column]) => column === c.id);
        });
        return page(rows, next.map((part) => part.join("_")).join("."));
      }),
    );
    // R = never cast: Db (and through it SqlClient) is resolved from the caller's context at call time.
  }) as unknown as ReturnType<QueryShape["list"]>;

const list: QueryShape["list"] = (input = {}) => {
  const limit = input.limit ?? DEFAULT_LIMIT;
  return Number.isInteger(limit) && limit >= 1 && limit <= MAX_LIMIT
    ? read(input, limit)
    : Effect.fail(
        new InvalidInput({
          message: `limit must be an integer from 1 to ${MAX_LIMIT}.`,
        }),
      );
};

const listAll: QueryShape["listAll"] = (input = {}) => read(input, null);

export const QueryLive: Layer.Layer<Query> = Layer.succeed(Query, {
  list,
  listAll,
});
