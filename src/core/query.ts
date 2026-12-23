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

export interface QueryShape {
  list: (
    input?: QueryListInput,
  ) => Effect.Effect<
    QueryListResult,
    | InvalidInput
    | BoardNotFound
    | BoardRequired
    | ColumnNotFound
    | ReltypeNotFound
    | DbBusy
    | DbCorrupt,
    never
  >;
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
    if (column === undefined) return null;
    const found = yield* effect(getColumn, { board_id: boardId, id: column });
    if (found === null) return yield* new ColumnNotFound({ column });
    return found;
  });

const canonicalTags = (
  tags: readonly string[] | undefined,
): string[] | null => {
  if (tags === undefined || tags.length === 0) return null;
  return [...new Set(tags.map((t) => t.toLowerCase()))].sort();
};

const parseTags = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map((v) => String(v));
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v));
    } catch {
      return [];
    }
  }
  return [];
};

type LinkSpec = { type: string; side: "from" | "to" | "both" };

/** Turns relationship-type names (either side of a pair) into link specs. Null means no filter. */
const resolveLinkTypes = (
  boardId: string,
  names: readonly string[] | undefined,
) =>
  Effect.gen(function* () {
    if (names === undefined || names.length === 0) return null;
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

interface CursorScope {
  readonly board: string;
  readonly column: string | null;
  readonly tags: string[] | null;
  readonly claimed: boolean | null;
  readonly stale: boolean | null;
  readonly archived: boolean;
  readonly has_link: LinkSpec[] | null;
  readonly no_link: LinkSpec[] | null;
}

/** A column that was read up to this rank and ticket ID. */
type ReadTo = readonly [column: string, rank: string, id: string];

/** Above every rank: the column has nothing left to show. */
const READ_TO_END = "~";

/** Where the next page starts. */
interface Position {
  /**
   * Active lists: how far each column was read, by column ID. A single column
   * position would point into another column once columns are added, moved or
   * removed.
   */
  readonly read_to: readonly ReadTo[];
  /** Archived lists: the last ticket number shown. */
  readonly after: number;
}

const START: Position = { read_to: [], after: 0 };

interface CursorPayload extends CursorScope, Position {
  readonly v: 2;
}

const encodeCursor = (payload: CursorPayload): string =>
  Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");

const decodeCursor = (
  text: string,
  scope: CursorScope,
): Effect.Effect<CursorPayload, InvalidInput> =>
  Effect.suspend(() => {
    const fail = (message: string) =>
      Effect.fail(new InvalidInput({ message }));
    // Reject non-base64url text up front: Buffer.from(..., "base64url")
    // silently drops invalid characters instead of failing.
    if (!/^[A-Za-z0-9_-]+$/.test(text)) {
      return fail("The cursor is malformed.");
    }
    let parsed: unknown;
    try {
      const raw = Buffer.from(text, "base64url").toString("utf8");
      parsed = JSON.parse(raw);
    } catch {
      return fail("The cursor is malformed.");
    }
    if (parsed === null || typeof parsed !== "object") {
      return fail("The cursor is malformed.");
    }
    const p = parsed as Record<string, unknown>;
    const isSpecs = (v: unknown) =>
      v === null ||
      (Array.isArray(v) &&
        v.every(
          (x) =>
            x !== null &&
            typeof x === "object" &&
            typeof (x as LinkSpec).type === "string" &&
            ["from", "to", "both"].includes((x as LinkSpec).side),
        ));
    const isReadTo = (v: unknown) =>
      Array.isArray(v) &&
      v.every(
        (x) =>
          Array.isArray(x) &&
          x.length === 3 &&
          x.every((part) => typeof part === "string"),
      );
    const isNullableBool = (v: unknown) => v === null || typeof v === "boolean";
    const isTags = (v: unknown) =>
      v === null ||
      (Array.isArray(v) && v.every((item) => typeof item === "string"));
    if (
      p.v !== 2 ||
      typeof p.board !== "string" ||
      !(p.column === null || typeof p.column === "string") ||
      !isTags(p.tags) ||
      !isNullableBool(p.claimed) ||
      !isNullableBool(p.stale) ||
      typeof p.archived !== "boolean" ||
      !isSpecs(p.has_link) ||
      !isSpecs(p.no_link) ||
      !isReadTo(p.read_to) ||
      !Number.isInteger(p.after)
    ) {
      return fail("The cursor is malformed.");
    }
    const payload = p as unknown as CursorPayload;
    const spec = (v: LinkSpec[] | null) => JSON.stringify(v);
    const sameScope =
      payload.board === scope.board &&
      payload.column === scope.column &&
      payload.claimed === scope.claimed &&
      payload.stale === scope.stale &&
      payload.archived === scope.archived &&
      spec(payload.has_link) === spec(scope.has_link) &&
      spec(payload.no_link) === spec(scope.no_link) &&
      JSON.stringify(payload.tags) === JSON.stringify(scope.tags);
    if (!sameScope) {
      return fail(
        "The cursor was issued for a different board or set of filters.",
      );
    }
    return Effect.succeed(payload);
  });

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
  tags: parseTags(row.tags),
  rev: row.rev,
  holder: row.claim_holder ?? null,
  stale: row.stale === 1,
});

const list: QueryShape["list"] = (input = {}) =>
  Effect.gen(function* () {
    const limit = input.limit ?? DEFAULT_LIMIT;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      return yield* new InvalidInput({
        message: `limit must be an integer from 1 to ${MAX_LIMIT}.`,
      });
    }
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
        const cursor =
          input.cursor === undefined
            ? null
            : yield* decodeCursor(input.cursor, scope);
        const from: Position = cursor ?? START;
        const params = {
          now: yield* nowIso,
          board_id: board.id,
          column_id: input.column ?? null,
          tags: tags === null ? null : JSON.stringify(tags),
          claimed: claimed === null ? null : claimed ? 1 : 0,
          stale: stale === null ? null : stale ? 1 : 0,
          has_link: hasLink === null ? null : JSON.stringify(hasLink),
          no_link: noLink === null ? null : JSON.stringify(noLink),
          // One more than asked for shows whether there is a next page.
          limit: limit + 1,
        };
        /** The last ticket shown, if another page follows it. */
        const lastBeforeNext = <Row>(rows: readonly Row[]): Row | undefined =>
          rows.length > limit ? rows[limit - 1] : undefined;
        const page = (
          rows: readonly SummaryRow[],
          next?: Position,
        ): QueryListResult => ({
          board: board.id,
          tickets: rows.slice(0, limit).map(toSummary),
          ...(next && {
            next_cursor: encodeCursor({ v: 2, ...scope, ...next }),
          }),
        });

        if (archived) {
          const rows = yield* effect(listArchivedTickets, {
            ...params,
            after: from.after,
          });
          const last = lastBeforeNext(rows);
          return page(rows, last && { ...START, after: last.number });
        }
        const rows = yield* effect(listTickets, {
          ...params,
          archived: 0,
          read_to: JSON.stringify(from.read_to),
        });
        const last = lastBeforeNext(rows);
        if (last === undefined) return page(rows);
        // The page ends inside one column. Those before it are finished; those
        // after it are where the last page left them, if they were read at all.
        const columns = yield* effect(listColumns, { board_id: board.id });
        const readTo = columns.flatMap((c): readonly ReadTo[] => {
          if (c.position < last.column_position)
            return [[c.id, READ_TO_END, ""]];
          if (c.id === last.column_id) return [[c.id, last.rank, last.id]];
          return from.read_to.filter(([column]) => column === c.id);
        });
        return page(rows, { ...START, read_to: readTo });
      }),
    );
    // R = never cast: Db (and through it SqlClient) is resolved from the caller's context at call time.
  }) as unknown as ReturnType<QueryShape["list"]>;

export const QueryLive: Layer.Layer<Query> = Layer.succeed(Query, {
  list,
});
