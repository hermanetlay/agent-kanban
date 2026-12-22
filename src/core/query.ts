import { Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  getColumn,
  listBoards,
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

interface CursorPayload {
  readonly v: 1;
  readonly board: string;
  readonly column: string | null;
  readonly tags: string[] | null;
  readonly claimed: boolean | null;
  readonly stale: boolean | null;
  readonly archived: boolean;
  readonly has_link: LinkSpec[] | null;
  readonly no_link: LinkSpec[] | null;
  readonly position: number;
  readonly rank: string;
  readonly id: string;
}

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
    const isNullableBool = (v: unknown) => v === null || typeof v === "boolean";
    const isTags = (v: unknown) =>
      v === null ||
      (Array.isArray(v) && v.every((item) => typeof item === "string"));
    if (
      p.v !== 1 ||
      typeof p.board !== "string" ||
      !(p.column === null || typeof p.column === "string") ||
      !isTags(p.tags) ||
      !isNullableBool(p.claimed) ||
      !isNullableBool(p.stale) ||
      typeof p.archived !== "boolean" ||
      !isSpecs(p.has_link) ||
      !isSpecs(p.no_link) ||
      !Number.isInteger(p.position) ||
      typeof p.rank !== "string" ||
      typeof p.id !== "string"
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
        const now = yield* nowIso;
        const rows = yield* effect(listTickets, {
          now,
          board_id: board.id,
          archived: archived ? 1 : 0,
          column_id: input.column ?? null,
          tags: tags === null ? null : JSON.stringify(tags),
          claimed: claimed === null ? null : claimed ? 1 : 0,
          stale: stale === null ? null : stale ? 1 : 0,
          has_link: hasLink === null ? null : JSON.stringify(hasLink),
          no_link: noLink === null ? null : JSON.stringify(noLink),
          cursor_position: cursor?.position ?? -1,
          cursor_rank: cursor?.rank ?? "",
          cursor_id: cursor?.id ?? "",
          limit: limit + 1,
        });
        const hasMore = rows.length > limit;
        const pageRows = hasMore ? rows.slice(0, limit) : rows;
        const tickets: TicketSummary[] = pageRows.map((row) => ({
          id: row.id,
          title: row.title,
          column: row.column_id,
          rank: row.rank,
          tags: parseTags(row.tags),
          rev: row.rev,
          holder: row.claim_holder ?? null,
          stale: row.stale === 1,
        }));
        const result: QueryListResult = { board: board.id, tickets };
        if (hasMore) {
          const last = pageRows[pageRows.length - 1];
          if (last !== undefined) {
            const next: QueryListResult = {
              board: board.id,
              tickets,
              next_cursor: encodeCursor({
                v: 1,
                ...scope,
                position: last.column_position,
                rank: last.rank,
                id: last.id,
              }),
            };
            return next;
          }
        }
        return result;
      }),
    );
    // R = never cast: Db (and through it SqlClient) is resolved from the caller's context at call time.
  }) as unknown as ReturnType<QueryShape["list"]>;

export const QueryLive: Layer.Layer<Query> = Layer.succeed(Query, {
  list,
});
