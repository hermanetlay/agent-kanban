import { Context, Effect, Layer, Option } from "effect";
import type { SqlClient, SqlError } from "effect/sql";

import { effect } from "reylo/effect";
import {
  appendClaimLog,
  bumpBoardIdCounter,
  countReltypeLinks,
  createBoard,
  deleteBoard,
  deleteBoardClaimLog,
  deleteClaim,
  getBoardByName,
  getColumn,
  insertColumn,
  insertDefaultColumns,
  insertDefaultReltypes,
  insertReltype,
  lastRankInColumn,
  listBoards,
  listColumns,
  listColumnTicketsForMove,
  listReltypes,
  moveTicket,
  removeColumn as removeColumnQuery,
  removeReltype,
  renameBoard,
  renameColumn as renameColumnQuery,
  setColumnFlags as setColumnFlagsQuery,
  setColumnPosition,
  setStaleThreshold as setStaleThresholdQuery,
  shiftColumnsPark,
  shiftColumnsSettle,
} from "../queries/generated.ts";
import { boardIdLetters } from "./board-id.ts";
import { readBoardConfig } from "./config.ts";
import { Db, isSqliteConstraint } from "./db.ts";
import {
  BoardExists,
  BoardNotFound,
  BoardRequired,
  ColumnExists,
  ColumnNotEmpty,
  ColumnNotFound,
  type DbBusy,
  type DbCorrupt,
  InvalidInput,
  ReltypeInUse,
  ReltypeNotFound,
} from "./errors.ts";
import { Faults } from "./faults.ts";
import { columnIdFromName } from "./ids.ts";
import { rankBetween } from "./ranks.ts";
import { nowIso } from "./time.ts";

export interface BoardRef {
  readonly id: string;
  readonly name: string;
}

export interface Column {
  readonly board_id: string;
  readonly id: string;
  readonly name: string;
  readonly position: number;
  readonly auto_release: number;
}

export interface RelType {
  readonly board_id: string;
  readonly id: string;
  readonly name: string;
  readonly inverse: string;
}

type DbError = DbBusy | DbCorrupt;
type BoardsDeps = Db | Faults;

export interface BoardsShape {
  create: (input: {
    readonly name: string;
  }) => Effect.Effect<
    { readonly board_id: string; readonly created: string },
    BoardExists | InvalidInput | DbError,
    BoardsDeps
  >;
  rename: (input: {
    readonly board?: string | undefined;
    readonly name: string;
  }) => Effect.Effect<
    { readonly board_id: string; readonly name: string },
    BoardExists | BoardNotFound | BoardRequired | InvalidInput | DbError,
    BoardsDeps
  >;
  delete: (input: {
    readonly board?: string | undefined;
  }) => Effect.Effect<
    { readonly board_id: string },
    BoardNotFound | BoardRequired | DbError,
    BoardsDeps
  >;
  list: () => Effect.Effect<BoardRef[], DbError, BoardsDeps>;
  resolve: (input: {
    readonly board?: string | undefined;
  }) => Effect.Effect<
    string,
    BoardNotFound | BoardRequired | DbError,
    BoardsDeps
  >;
  resolveForTemplate: (input: {
    readonly board?: string | undefined;
  }) => Effect.Effect<
    Option.Option<string>,
    BoardNotFound | DbError,
    BoardsDeps
  >;
  setStaleThreshold: (input: {
    readonly board: string;
    readonly minutes: number;
  }) => Effect.Effect<
    { readonly board: string; readonly stale_threshold_minutes: number },
    InvalidInput | BoardNotFound | DbError,
    BoardsDeps
  >;
  listColumns: (input: {
    readonly board?: string | undefined;
  }) => Effect.Effect<
    Column[],
    BoardNotFound | BoardRequired | DbError,
    BoardsDeps
  >;
  addColumn: (input: {
    readonly board?: string | undefined;
    readonly name: string;
    readonly position?: number;
    readonly auto_release?: boolean;
  }) => Effect.Effect<
    Column,
    | BoardNotFound
    | BoardRequired
    | ColumnExists
    | ColumnNotFound
    | InvalidInput
    | DbError,
    BoardsDeps
  >;
  renameColumn: (input: {
    readonly board?: string | undefined;
    readonly column: string;
    readonly name: string;
  }) => Effect.Effect<
    { readonly id: string; readonly name: string },
    | BoardNotFound
    | BoardRequired
    | ColumnExists
    | ColumnNotFound
    | InvalidInput
    | DbError,
    BoardsDeps
  >;
  removeColumn: (input: {
    readonly board?: string | undefined;
    readonly column: string;
    readonly move_to?: string;
  }) => Effect.Effect<
    { readonly column: string; readonly moved: number },
    | BoardNotFound
    | BoardRequired
    | ColumnNotEmpty
    | ColumnNotFound
    | InvalidInput
    | DbError,
    BoardsDeps
  >;
  reorderColumn: (input: {
    readonly board?: string | undefined;
    readonly column: string;
    readonly before?: string;
    readonly after?: string;
    readonly position?: number;
  }) => Effect.Effect<
    Column[],
    BoardNotFound | BoardRequired | ColumnNotFound | InvalidInput | DbError,
    BoardsDeps
  >;
  setColumnFlags: (input: {
    readonly board?: string | undefined;
    readonly column: string;
    readonly auto_release?: boolean;
  }) => Effect.Effect<
    { readonly id: string; readonly auto_release: number },
    BoardNotFound | BoardRequired | ColumnNotFound | DbError,
    BoardsDeps
  >;
  listRelTypes: (input: {
    readonly board?: string | undefined;
  }) => Effect.Effect<
    RelType[],
    BoardNotFound | BoardRequired | DbError,
    BoardsDeps
  >;
  addRelType: (input: {
    readonly board?: string | undefined;
    readonly id: string;
    readonly name?: string;
    readonly inverse?: string;
  }) => Effect.Effect<
    RelType,
    BoardNotFound | BoardRequired | InvalidInput | DbError,
    BoardsDeps
  >;
  removeRelType: (input: {
    readonly board?: string | undefined;
    readonly id: string;
  }) => Effect.Effect<
    { readonly id: string },
    BoardNotFound | BoardRequired | ReltypeNotFound | ReltypeInUse | DbError,
    BoardsDeps
  >;
}

/** Boards, columns and relationship types (RFC-0003 §2). */
export class Boards extends Context.Service<Boards, BoardsShape>()(
  "kb/Boards",
) {}

const catchConstraint = <A, E, R, E2 = never>(
  eff: Effect.Effect<A, E, R>,
  codes: string | readonly string[],
  handler: () => Effect.Effect<A, E2, R>,
): Effect.Effect<A, E | E2, R> =>
  Effect.catch(
    eff,
    (err): Effect.Effect<A, E | E2, R> =>
      isSqliteConstraint(err, codes) ? handler() : Effect.fail(err as E),
  );

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** The name without the spaces around it. */
const validateBoardName = (raw: string): Effect.Effect<string, InvalidInput> =>
  Effect.gen(function* () {
    const name = raw.trim();
    if (name.length > 100)
      return yield* new InvalidInput({
        message: "Board name must be at most 100 characters.",
      });
    if (!/^[A-Za-z0-9 _-]*$/.test(name))
      return yield* new InvalidInput({
        message:
          "Board name may contain only ASCII letters, digits, spaces, hyphens and underscores.",
      });
    if (boardIdLetters(name).length === 0)
      return yield* new InvalidInput({
        message:
          "Board name must have at least one word starting with a letter.",
      });
    return name;
  });

/** The trimmed name of a column, and the ID that a new column gets from it. */
const parseColumnName = (
  raw: string,
): Effect.Effect<
  { readonly id: string; readonly name: string },
  InvalidInput
> => {
  const id = columnIdFromName(raw);
  return id === ""
    ? Effect.fail(
        new InvalidInput({ message: "A column name needs letters or digits." }),
      )
    : Effect.succeed({ id, name: raw.trim() });
};

const toBoardRefs = (rows: readonly BoardRef[]): BoardRef[] =>
  rows.map((b) => ({ id: b.id, name: b.name }));

const resolveRequiredBoardId = (
  board: string,
): Effect.Effect<
  string,
  BoardNotFound | SqlError.SqlError,
  SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    const rows = yield* effect(listBoards, {});
    const wanted = board.toLowerCase();
    const found = rows.find((b) => b.id.toLowerCase() === wanted);
    if (found) return found.id;
    return yield* new BoardNotFound({ boards: toBoardRefs(rows) });
  });

/** The board rule (FR2), run inside the current read or write transaction. */
const resolveBoardId = (
  board: string | null | undefined,
): Effect.Effect<
  string,
  BoardNotFound | BoardRequired | SqlError.SqlError,
  SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    if (board != null) return yield* resolveRequiredBoardId(board);
    const rows = yield* effect(listBoards, {});
    if (rows.length === 0) return yield* new BoardNotFound({ boards: [] });
    if (rows.length === 1) return (rows[0] as BoardRef).id;
    return yield* new BoardRequired({ boards: toBoardRefs(rows) });
  });

const bumpBoardCounter = (
  prefix: string,
): Effect.Effect<number, SqlError.SqlError, SqlClient.SqlClient> =>
  Effect.gen(function* () {
    const row = yield* effect(bumpBoardIdCounter, { prefix });
    return row.last_number;
  });

const updateStaleThreshold = (
  boardId: string,
  minutes: number,
): Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient> =>
  Effect.asVoid(effect(setStaleThresholdQuery, { minutes, id: boardId }));

// ---------------------------------------------------------------------------
// Service implementation
// ---------------------------------------------------------------------------

// Db.write/Db.read map SqlError failures to DbBusy/DbCorrupt or a defect, so
// SqlError never escapes a service method. This narrows the error type without
// hiding the environment requirement R.
const asBoardsErrors = <A, E, R>(
  eff: Effect.Effect<A, E, R>,
): Effect.Effect<A, Exclude<E, SqlError.SqlError>, R> =>
  eff as Effect.Effect<A, Exclude<E, SqlError.SqlError>, R>;

const makeBoards = (): BoardsShape => {
  const create: BoardsShape["create"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const name = yield* validateBoardName(input.name);
        const config = yield* readBoardConfig;
        const db = yield* Db;
        const faults = yield* Faults;
        return yield* db.write(
          Effect.gen(function* () {
            const existing = yield* effect(getBoardByName, { name });
            const existingId = existing?.id;
            if (existingId !== undefined) {
              return yield* new BoardExists({ board_id: existingId });
            }
            const prefix = boardIdLetters(name);
            const number = yield* bumpBoardCounter(prefix);
            const id = `${prefix}${number}`;
            const created = yield* nowIso;
            yield* catchConstraint(
              effect(createBoard, { id, name, created }),
              "SQLITE_CONSTRAINT_UNIQUE",
              () =>
                Effect.gen(function* () {
                  const winner = yield* effect(getBoardByName, { name });
                  return yield* new BoardExists({
                    board_id: winner?.id ?? id,
                  });
                }),
            );
            if (config.stale_threshold_minutes !== undefined)
              yield* updateStaleThreshold(id, config.stale_threshold_minutes);
            yield* faults.check("boards.create.after-board-row");
            for (const [position, column] of config.columns.entries())
              yield* effect(insertColumn, {
                board_id: id,
                id: column.id,
                name: column.name,
                position,
                auto_release: column.auto_release ? 1 : 0,
              });
            if (config.columns.length === 0)
              yield* effect(insertDefaultColumns, { board_id: id });
            yield* effect(insertDefaultReltypes, { board_id: id });
            yield* faults.check("boards.create.after-columns");
            return { board_id: id, created };
          }),
        );
      }),
    );

  const rename: BoardsShape["rename"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const name = yield* validateBoardName(input.name);
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const existing = yield* effect(getBoardByName, { name });
            const existingId = existing?.id;
            if (existingId !== undefined && existingId !== boardId) {
              return yield* new BoardExists({ board_id: existingId });
            }
            yield* effect(renameBoard, { id: boardId, name });
            return { board_id: boardId, name };
          }),
        );
      }),
    );

  const remove: BoardsShape["delete"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        const faults = yield* Faults;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            yield* effect(deleteBoardClaimLog, { board_id: boardId });
            yield* faults.check("boards.delete.midway");
            yield* effect(deleteBoard, { id: boardId });
            return { board_id: boardId };
          }),
        );
      }),
    );

  const list: BoardsShape["list"] = () =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.read(
          Effect.map(effect(listBoards, {}), (rows) => toBoardRefs(rows)),
        );
      }),
    );

  const resolve: BoardsShape["resolve"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.read(resolveBoardId(input.board));
      }),
    );

  const resolveForTemplate: BoardsShape["resolveForTemplate"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.read(
          Effect.gen(function* () {
            const rows = yield* effect(listBoards, {});
            if (input.board != null) {
              const wanted = input.board.toLowerCase();
              const found = rows.find((b) => b.id.toLowerCase() === wanted);
              if (found) return Option.some(found.id);
              return yield* new BoardNotFound({ boards: toBoardRefs(rows) });
            }
            if (rows.length === 1) {
              const only = rows[0] as BoardRef;
              return Option.some(only.id);
            }
            return Option.none<string>();
          }),
        );
      }),
    );

  const setStaleThreshold: BoardsShape["setStaleThreshold"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const minutes = input.minutes;
        if (
          typeof minutes !== "number" ||
          !Number.isSafeInteger(minutes) ||
          minutes <= 0
        ) {
          return yield* new InvalidInput({
            message: "minutes must be a positive integer.",
          });
        }
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveRequiredBoardId(input.board);
            yield* updateStaleThreshold(boardId, minutes);
            return { board: boardId, stale_threshold_minutes: minutes };
          }),
        );
      }),
    );

  const listColumnsMethod: BoardsShape["listColumns"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.read(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const rows = yield* effect(listColumns, { board_id: boardId });
            return rows.map((r) => ({ ...r }));
          }),
        );
      }),
    );

  const addColumn: BoardsShape["addColumn"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const { id, name } = yield* parseColumnName(input.name);
            const existing = yield* effect(listColumns, { board_id: boardId });
            if (
              existing.some(
                (c) =>
                  c.id === id || c.name.toLowerCase() === name.toLowerCase(),
              )
            ) {
              return yield* new ColumnExists({ column: name });
            }
            const n = existing.length;
            const position = input.position ?? n;
            if (!Number.isInteger(position) || position < 0 || position > n) {
              return yield* new InvalidInput({
                message: `Column position must be between 0 and ${n}.`,
              });
            }
            yield* effect(shiftColumnsPark, {
              board_id: boardId,
              from_position: position,
              delta: 1,
            });
            yield* effect(shiftColumnsSettle, { board_id: boardId });
            const inserted = yield* effect(insertColumn, {
              board_id: boardId,
              id,
              name,
              position,
              auto_release: input.auto_release ? 1 : 0,
            });
            return inserted as Column;
          }),
        );
      }),
    );

  const renameColumn: BoardsShape["renameColumn"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const existing = yield* effect(listColumns, { board_id: boardId });
            const target = existing.find((c) => c.id === input.column);
            if (!target)
              return yield* new ColumnNotFound({ column: input.column });
            const { id: newId, name } = yield* parseColumnName(input.name);
            if (
              existing.some(
                (c) =>
                  c.id !== target.id &&
                  (c.name.toLowerCase() === name.toLowerCase() ||
                    c.id === newId),
              )
            ) {
              return yield* new ColumnExists({ column: name });
            }
            yield* effect(renameColumnQuery, {
              board_id: boardId,
              id: target.id,
              name,
            });
            return { id: target.id, name };
          }),
        );
      }),
    );

  const removeColumn: BoardsShape["removeColumn"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        const faults = yield* Faults;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const columns = yield* effect(listColumns, { board_id: boardId });
            const target = columns.find((c) => c.id === input.column);
            if (!target)
              return yield* new ColumnNotFound({ column: input.column });
            // OQ-54: a board must keep at least one column.
            if (columns.length === 1)
              return yield* new InvalidInput({
                message: "A board must have at least one column.",
              });

            let moveTo: Column | undefined;
            if (input.move_to !== undefined) {
              if (input.move_to === target.id)
                return yield* new InvalidInput({
                  message: "Cannot move tickets into the column being removed.",
                });
              moveTo = columns.find((c) => c.id === input.move_to);
              if (!moveTo)
                return yield* new ColumnNotFound({ column: input.move_to });
            }

            const tickets = yield* effect(listColumnTicketsForMove, {
              board_id: boardId,
              column_id: target.id,
            });
            if (tickets.length > 0 && moveTo === undefined)
              return yield* new ColumnNotEmpty({ column: target.id });

            if (moveTo !== undefined) {
              const last = yield* effect(lastRankInColumn, {
                board_id: boardId,
                column_id: moveTo.id,
              });
              const at = yield* nowIso;
              let bottom: string | null = last?.rank ?? null;
              for (const ticket of tickets) {
                // OQ-55: archived tickets move column but keep rank -1.
                const archived = ticket.archived === 1;
                if (!archived) bottom = rankBetween(bottom, null);
                yield* effect(moveTicket, {
                  id: ticket.id,
                  column_id: moveTo.id,
                  rank: archived ? "-1" : (bottom as string),
                  now: ticket.updated,
                });
                yield* faults.check("columns.remove.after-some-moved");
                if (moveTo.auto_release !== 1) continue;
                const claim = yield* effect(deleteClaim, {
                  ticket_id: ticket.id,
                });
                if (claim)
                  yield* effect(appendClaimLog, {
                    ticket_id: ticket.id,
                    action: "auto-release",
                    holder: claim.holder,
                    performed_by: claim.holder,
                    at,
                  });
              }
            }

            yield* effect(removeColumnQuery, {
              board_id: boardId,
              id: target.id,
            });
            yield* effect(shiftColumnsPark, {
              board_id: boardId,
              from_position: target.position + 1,
              delta: -1,
            });
            yield* effect(shiftColumnsSettle, { board_id: boardId });
            return { column: target.id, moved: tickets.length };
          }),
        );
      }),
    );

  const reorderColumn: BoardsShape["reorderColumn"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const columns = yield* effect(listColumns, { board_id: boardId });
            const target = columns.find((c) => c.id === input.column);
            if (!target)
              return yield* new ColumnNotFound({ column: input.column });
            const given = [input.before, input.after, input.position].filter(
              (v) => v !== undefined,
            ).length;
            if (given !== 1) {
              return yield* new InvalidInput({
                message:
                  "Give exactly one of before, after or position to reorder a column.",
              });
            }
            const remaining = columns.filter((c) => c.id !== target.id);
            let index: number;
            if (input.position !== undefined) {
              if (
                !Number.isInteger(input.position) ||
                input.position < 0 ||
                input.position >= columns.length
              ) {
                return yield* new InvalidInput({
                  message: `Column position must be between 0 and ${columns.length - 1}.`,
                });
              }
              index = input.position;
            } else if (input.before !== undefined) {
              if (input.before === target.id)
                return yield* new InvalidInput({
                  message: "Cannot place a column before itself.",
                });
              const anchor = remaining.findIndex((c) => c.id === input.before);
              if (anchor < 0)
                return yield* new ColumnNotFound({ column: input.before });
              index = anchor;
            } else {
              const after = input.after as string;
              if (after === target.id)
                return yield* new InvalidInput({
                  message: "Cannot place a column after itself.",
                });
              const anchor = remaining.findIndex((c) => c.id === after);
              if (anchor < 0)
                return yield* new ColumnNotFound({ column: after });
              index = anchor + 1;
            }
            const order = [...remaining];
            order.splice(index, 0, target);
            // Park every column at a negative position first, then assign the
            // final positions one by one. Positions are unique per board, so
            // this park-all-then-set approach avoids transient collisions.
            yield* effect(shiftColumnsPark, {
              board_id: boardId,
              from_position: 0,
              delta: 0,
            });
            for (let i = 0; i < order.length; i++) {
              yield* effect(setColumnPosition, {
                board_id: boardId,
                id: (order[i] as Column).id,
                position: i,
              });
            }
            const rows = yield* effect(listColumns, { board_id: boardId });
            return rows.map((r) => ({ ...r }));
          }),
        );
      }),
    );

  const setColumnFlags: BoardsShape["setColumnFlags"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const existing = yield* effect(getColumn, {
              board_id: boardId,
              id: input.column,
            });
            if (!existing)
              return yield* new ColumnNotFound({ column: input.column });
            const auto_release =
              input.auto_release === undefined
                ? existing.auto_release
                : Number(input.auto_release);
            yield* effect(setColumnFlagsQuery, {
              board_id: boardId,
              id: existing.id,
              auto_release,
            });
            return { id: existing.id, auto_release };
          }),
        );
      }),
    );

  const listRelTypes: BoardsShape["listRelTypes"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.read(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const rows = yield* effect(listReltypes, { board_id: boardId });
            return rows.map((r) => ({ ...r }));
          }),
        );
      }),
    );

  const addRelType: BoardsShape["addRelType"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const id = input.id.trim();
        const inverse = (input.inverse ?? id).trim();
        for (const name of [id, inverse])
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
            return yield* new InvalidInput({
              message: `Relationship name "${name}" must be kebab-case, for example "part-of".`,
            });
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const existing = yield* effect(listReltypes, {
              board_id: boardId,
            });
            // A name belongs to one type only (FR14).
            const taken = [id, inverse].find((name) =>
              existing.some((r) => r.id === name || r.inverse === name),
            );
            if (taken !== undefined)
              return yield* new InvalidInput({
                message: `Another relationship type on this board already uses the name "${taken}".`,
              });
            const inserted = yield* effect(insertReltype, {
              board_id: boardId,
              id,
              name: input.name ?? id,
              inverse,
            });
            return inserted as RelType;
          }),
        );
      }),
    );

  const removeRelType: BoardsShape["removeRelType"] = (input) =>
    asBoardsErrors(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const existing = yield* effect(listReltypes, {
              board_id: boardId,
            });
            if (!existing.some((r) => r.id === input.id)) {
              return yield* new ReltypeNotFound({ type: input.id });
            }
            const used = yield* effect(countReltypeLinks, {
              board_id: boardId,
              type: input.id,
            });
            if (used.links > 0) {
              return yield* new ReltypeInUse({ id: input.id });
            }
            yield* effect(removeReltype, {
              board_id: boardId,
              id: input.id,
            });
            return { id: input.id };
          }),
        );
      }),
    );

  return {
    create,
    rename,
    delete: remove,
    list,
    resolve,
    resolveForTemplate,
    setStaleThreshold,
    listColumns: listColumnsMethod,
    addColumn,
    renameColumn,
    removeColumn,
    reorderColumn,
    setColumnFlags,
    listRelTypes,
    addRelType,
    removeRelType,
  };
};

export const BoardsLive: Layer.Layer<Boards> = Layer.succeed(
  Boards,
  makeBoards(),
);
