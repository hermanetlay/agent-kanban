import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Clock, Context, Effect, Layer, Option } from "effect";
import { SqlClient, type SqlError } from "effect/sql";

import { effect } from "reylo/effect";
import {
  appendClaimLog,
  countColumnTickets,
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
  listReltypes,
  moveTicket,
  removeColumn as removeColumnQuery,
  removeReltype,
  renameBoard,
  renameColumn as renameColumnQuery,
  setColumnFlags as setColumnFlagsQuery,
  setColumnPosition,
  shiftColumnsPark,
  shiftColumnsSettle,
} from "../queries/generated.ts";
import { boardIdLetters } from "./board-id.ts";
import { Db } from "./db.ts";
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
import { rankBetween } from "./ranks.ts";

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
  readonly blocking: number;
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
    readonly blocking?: boolean;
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

const nowIso = Effect.map(Clock.currentTimeMillis, (ms) =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"),
);

type SqlErrorLike = {
  readonly _tag?: string;
  readonly reason?: {
    readonly _tag?: string;
    readonly cause?: { readonly code?: unknown };
  };
};

const sqliteConstraintCode = (err: unknown): string | undefined => {
  if (!err || typeof err !== "object") return undefined;
  const e = err as SqlErrorLike;
  if (e._tag !== "SqlError") return undefined;
  if (e.reason?._tag !== "ConstraintError") return undefined;
  const code = e.reason.cause?.code;
  return typeof code === "string" ? code : undefined;
};

const catchConstraint = <A, E, R, E2 = never>(
  eff: Effect.Effect<A, E, R>,
  handler: (code: string) => Effect.Effect<A, E2, R> | undefined,
): Effect.Effect<A, E | E2, R> =>
  Effect.catch(eff, (err): Effect.Effect<A, E | E2, R> => {
    const code = sqliteConstraintCode(err);
    if (code !== undefined) {
      const mapped = handler(code);
      if (mapped !== undefined) return mapped;
    }
    return Effect.fail(err as E);
  });

// ---------------------------------------------------------------------------
// Global config for new boards (FR5, RFC-0002 §2)
// ---------------------------------------------------------------------------

class ConfigError extends Error {
  constructor(
    readonly line: number,
    readonly detail: string,
  ) {
    super(detail);
  }
}

interface ConfigColumn {
  name?: string;
  auto_release?: boolean;
  line: number;
}

interface BoardConfig {
  columns?: { readonly name: string; readonly auto_release: boolean }[];
  stale_threshold_minutes?: number;
}

const configFilePath = (): string => {
  const xdg = process.env.XDG_CONFIG_HOME;
  const home = process.env.HOME ?? homedir();
  const base = xdg && xdg.length > 0 ? xdg : join(home, ".config");
  return join(base, "kb", "config.yaml");
};

const stripConfigComment = (line: string): string => {
  let quote: "'" | '"' | undefined;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (quote !== undefined) {
      if (c === quote) {
        if (quote === "'" && line[i + 1] === "'") i++;
        else quote = undefined;
      } else if (quote === '"' && c === "\\") {
        i++;
      }
    } else if (c === "'" || c === '"') {
      quote = c;
    } else if (c === "#") {
      return line.slice(0, i);
    }
  }
  return line;
};

const parseConfigScalar = (raw: string, line: number): string => {
  const s = raw.trim();
  if (s === "") return "";
  if (s.startsWith("'")) {
    if (s.length < 2 || !s.endsWith("'"))
      throw new ConfigError(line, "unclosed quote");
    return s.slice(1, -1).replaceAll("''", "'");
  }
  if (s.startsWith('"')) {
    if (s.length < 2 || !s.endsWith('"'))
      throw new ConfigError(line, "unclosed quote");
    try {
      return JSON.parse(s) as string;
    } catch {
      throw new ConfigError(line, "invalid double-quoted text");
    }
  }
  if (/^[[\]{}|>&*!%@`]/.test(s))
    throw new ConfigError(line, "unsupported YAML value");
  return s;
};

const parseColumnProperty = (
  col: ConfigColumn,
  text: string,
  line: number,
  path: string,
): void => {
  const colon = text.indexOf(":");
  if (colon < 0) throw new ConfigError(line, "expected key: value");
  const key = text.slice(0, colon).trim();
  const value = parseConfigScalar(text.slice(colon + 1), line);
  if (key === "name") {
    col.name = value;
  } else if (key === "auto_release") {
    if (value === "true") col.auto_release = true;
    else if (value === "false") col.auto_release = false;
    else throw new ConfigError(line, "auto_release must be true or false");
  } else if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) {
    throw new ConfigError(line, `invalid key "${key}"`);
  } else {
    process.stderr.write(
      `kb: ${path}: unknown config key "${key}" on line ${line}; ignored.\n`,
    );
  }
};

const parseBoardConfig = (text: string, path: string): BoardConfig => {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const config: BoardConfig = {};
  let columns: ConfigColumn[] | undefined;
  let currentColumn: ConfigColumn | undefined;
  let inColumns = false;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const rawLine = lines[i] as string;
    if (/^\t/.test(rawLine))
      throw new ConfigError(lineNo, "tab indentation is not supported");
    const line = stripConfigComment(rawLine);
    if (line.trim() === "") continue;
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();

    if (inColumns && (indent > 0 || trimmed.startsWith("-"))) {
      if (trimmed.startsWith("-")) {
        currentColumn = { line: lineNo };
        columns ??= [];
        columns.push(currentColumn);
        const rest = trimmed.slice(1).trim();
        if (rest !== "") parseColumnProperty(currentColumn, rest, lineNo, path);
      } else {
        if (!currentColumn)
          throw new ConfigError(lineNo, "expected a list item");
        parseColumnProperty(currentColumn, trimmed, lineNo, path);
      }
      continue;
    }

    if (indent > 0) throw new ConfigError(lineNo, "unexpected indentation");
    inColumns = false;
    currentColumn = undefined;
    const colon = trimmed.indexOf(":");
    if (colon < 0) throw new ConfigError(lineNo, "expected key: value");
    const key = trimmed.slice(0, colon).trim();
    const rest = trimmed.slice(colon + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key))
      throw new ConfigError(lineNo, `invalid key "${key}"`);

    if (key === "columns") {
      if (rest === "") {
        columns = [];
        inColumns = true;
      } else if (rest === "[]") {
        columns = [];
      } else {
        throw new ConfigError(lineNo, "columns must be a list");
      }
    } else if (key === "stale_threshold_minutes") {
      if (!/^\d+$/.test(rest))
        throw new ConfigError(
          lineNo,
          "stale_threshold_minutes must be a positive integer",
        );
      const minutes = Number(rest);
      if (!Number.isSafeInteger(minutes) || minutes <= 0)
        throw new ConfigError(
          lineNo,
          "stale_threshold_minutes must be a positive integer",
        );
      config.stale_threshold_minutes = minutes;
    } else {
      process.stderr.write(
        `kb: ${path}: unknown config key "${key}" on line ${lineNo}; ignored.\n`,
      );
    }
  }

  if (columns !== undefined && columns.length > 0) {
    const out: { name: string; auto_release: boolean }[] = [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    for (const col of columns) {
      const name = col.name?.trim() ?? "";
      if (name === "")
        throw new ConfigError(col.line, "each column needs a name");
      const id = columnIdFromName(name);
      if (id === "")
        throw new ConfigError(col.line, "column name needs letters or digits");
      const lowerName = name.toLowerCase();
      if (seenIds.has(id) || seenNames.has(lowerName))
        throw new ConfigError(col.line, `duplicate column "${name}"`);
      seenIds.add(id);
      seenNames.add(lowerName);
      out.push({ name, auto_release: col.auto_release ?? false });
    }
    config.columns = out;
  }
  return config;
};

const readBoardConfig = (): Effect.Effect<BoardConfig, InvalidInput> =>
  Effect.suspend(() => {
    const path = configFilePath();
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "ENOENT") return Effect.succeed({});
      return Effect.fail(
        new InvalidInput({
          message: `Cannot read config ${path}: ${err instanceof Error ? err.message : String(err)}`,
          path,
        }),
      );
    }
    try {
      return Effect.succeed(parseBoardConfig(text, path));
    } catch (err) {
      if (err instanceof ConfigError) {
        return Effect.fail(
          new InvalidInput({
            message: `Invalid config ${path} on line ${err.line}: ${err.detail}`,
            line: err.line,
            path,
          }),
        );
      }
      return Effect.fail(
        new InvalidInput({
          message: `Invalid config ${path}: ${err instanceof Error ? err.message : String(err)}`,
          path,
        }),
      );
    }
  });

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const validateBoardName = (name: string): Effect.Effect<string, InvalidInput> =>
  Effect.gen(function* () {
    if (typeof name !== "string" || name.length === 0 || name.trim() === "")
      return yield* new InvalidInput({
        message: "Board name cannot be empty.",
      });
    if (name.length > 100)
      return yield* new InvalidInput({
        message: "Board name must be at most 100 characters.",
      });
    if (!/^[A-Za-z0-9 _-]+$/.test(name))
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

const columnIdFromName = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const toBoardRefs = (rows: readonly BoardRef[]): BoardRef[] =>
  rows.map((b) => ({ id: b.id, name: b.name }));

const resolveRequiredBoardId = (
  board: string | null | undefined,
): Effect.Effect<
  string,
  BoardNotFound | SqlError.SqlError,
  SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    const rows = yield* effect(listBoards, {});
    if (board == null) {
      return yield* new BoardNotFound({ boards: toBoardRefs(rows) });
    }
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
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql.unsafe<{ last_number: number }>(
      "insert into board_id_counters (prefix, last_number) values (?, 1) on conflict(prefix) do update set last_number = last_number + 1 returning last_number",
      [prefix],
    );
    return rows[0]?.last_number ?? 0;
  });

const updateStaleThreshold = (
  boardId: string,
  minutes: number,
): Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient> =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe(
      "update boards set stale_threshold_minutes = ? where id = ?",
      [minutes, boardId],
    );
  });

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
        const config = yield* readBoardConfig();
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
              (code) =>
                code.startsWith("SQLITE_CONSTRAINT_UNIQUE")
                  ? Effect.gen(function* () {
                      const winner = yield* effect(getBoardByName, { name });
                      return yield* new BoardExists({
                        board_id: winner?.id ?? id,
                      });
                    })
                  : undefined,
            );
            if (
              config.stale_threshold_minutes !== undefined &&
              config.stale_threshold_minutes !== 30
            ) {
              yield* updateStaleThreshold(id, config.stale_threshold_minutes);
            }
            yield* faults.check("boards.create.after-board-row");
            if (config.columns !== undefined && config.columns.length > 0) {
              for (let i = 0; i < config.columns.length; i++) {
                const col = config.columns[i] as {
                  readonly name: string;
                  readonly auto_release: boolean;
                };
                yield* effect(insertColumn, {
                  board_id: id,
                  id: columnIdFromName(col.name),
                  name: col.name,
                  position: i,
                  auto_release: col.auto_release ? 1 : 0,
                });
              }
            } else {
              yield* effect(insertDefaultColumns, { board_id: id });
            }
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
            const updated = yield* catchConstraint(
              effect(renameBoard, { id: boardId, name }),
              (code) =>
                code.startsWith("SQLITE_CONSTRAINT_UNIQUE")
                  ? Effect.fail(
                      new BoardExists({ board_id: existingId ?? boardId }),
                    )
                  : undefined,
            );
            return { board_id: boardId, name: updated?.name ?? name };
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
          !Number.isInteger(minutes) ||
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
            const name = input.name.trim();
            if (name === "")
              return yield* new InvalidInput({
                message: "Column name cannot be empty.",
              });
            const id = columnIdFromName(name);
            if (id === "")
              return yield* new InvalidInput({
                message: "Column name needs letters or digits.",
              });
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
            if (position < n) {
              yield* effect(shiftColumnsPark, {
                board_id: boardId,
                from_position: position,
                delta: 1,
              });
              yield* effect(shiftColumnsSettle, { board_id: boardId });
            }
            const inserted = yield* catchConstraint(
              effect(insertColumn, {
                board_id: boardId,
                id,
                name,
                position,
                auto_release: input.auto_release ? 1 : 0,
              }),
              (code) =>
                code.startsWith("SQLITE_CONSTRAINT_PRIMARYKEY") ||
                code.startsWith("SQLITE_CONSTRAINT_UNIQUE")
                  ? Effect.fail(new ColumnExists({ column: name }))
                  : undefined,
            );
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
            const name = input.name.trim();
            if (name === "")
              return yield* new InvalidInput({
                message: "Column name cannot be empty.",
              });
            const derivedId = columnIdFromName(name);
            if (derivedId === "")
              return yield* new InvalidInput({
                message: "Column name needs letters or digits.",
              });
            if (
              existing.some(
                (c) =>
                  c.id !== target.id &&
                  (c.name.toLowerCase() === name.toLowerCase() ||
                    c.id === derivedId),
              )
            ) {
              return yield* new ColumnExists({ column: name });
            }
            const updated = yield* effect(renameColumnQuery, {
              board_id: boardId,
              id: target.id,
              name,
            });
            return { id: target.id, name: updated?.name ?? name };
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

            const count = yield* effect(countColumnTickets, {
              board_id: boardId,
              column_id: target.id,
            });
            if (count.tickets > 0 && moveTo === undefined) {
              return yield* new ColumnNotEmpty({ column: target.id });
            }

            const movedIds: string[] = [];
            if (count.tickets > 0 && moveTo !== undefined) {
              const sql = yield* SqlClient.SqlClient;
              const tickets = yield* sql.unsafe<{
                id: string;
                rank: string;
                updated: string;
              }>(
                "select id, rank, updated from tickets where board_id = ? and column_id = ? order by rank, id",
                [boardId, target.id],
              );
              const last = yield* effect(lastRankInColumn, {
                board_id: boardId,
                column_id: moveTo.id,
              });
              let previous: string | null = last?.rank ?? null;
              for (const ticket of tickets) {
                const rank = rankBetween(previous, null);
                yield* effect(moveTicket, {
                  id: ticket.id,
                  column_id: moveTo.id,
                  rank,
                  now: ticket.updated,
                });
                previous = rank;
                movedIds.push(ticket.id);
                yield* faults.check("columns.remove.after-some-moved");
              }
              if (moveTo.auto_release === 1) {
                const at = yield* nowIso;
                for (const ticketId of movedIds) {
                  const claim = yield* effect(deleteClaim, {
                    ticket_id: ticketId,
                  });
                  if (claim) {
                    yield* effect(appendClaimLog, {
                      ticket_id: ticketId,
                      action: "auto-release",
                      holder: claim.holder,
                      performed_by: claim.holder,
                      at,
                    });
                  }
                }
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
            return { column: target.id, moved: movedIds.length };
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
            if (input.auto_release === undefined) {
              return {
                id: existing.id,
                auto_release: existing.auto_release,
              };
            }
            const updated = yield* effect(setColumnFlagsQuery, {
              board_id: boardId,
              id: input.column,
              auto_release: input.auto_release ? 1 : 0,
            });
            return {
              id: updated?.id ?? input.column,
              auto_release:
                updated?.auto_release ?? (input.auto_release ? 1 : 0),
            };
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
        if (id === "")
          return yield* new InvalidInput({
            message: "Relationship type ID cannot be empty.",
          });
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
          return yield* new InvalidInput({
            message: `Relationship type ID "${id}" must be kebab-case.`,
          });
        const inverse = (input.inverse ?? id).trim();
        if (inverse === "")
          return yield* new InvalidInput({
            message: "Relationship type inverse cannot be empty.",
          });
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(inverse))
          return yield* new InvalidInput({
            message: `Relationship type inverse "${inverse}" must be kebab-case.`,
          });
        const db = yield* Db;
        return yield* db.write(
          Effect.gen(function* () {
            const boardId = yield* resolveBoardId(input.board);
            const existing = yield* effect(listReltypes, {
              board_id: boardId,
            });
            if (existing.some((r) => r.id === id)) {
              return yield* new InvalidInput({
                message: `Relationship type "${id}" already exists on this board.`,
              });
            }
            // OQ candidate: RFC-0002 §3 does not say what happens when a new
            // id or inverse collides with another relationship type's existing
            // id or inverse (e.g. id "blocks" vs depends-on's inverse
            // "blocks"). Left unvalidated until the OQ is decided.
            const inserted = yield* catchConstraint(
              effect(insertReltype, {
                board_id: boardId,
                id,
                name: input.name ?? id,
                inverse,
                blocking: input.blocking ? 1 : 0,
              }),
              (code) =>
                code.startsWith("SQLITE_CONSTRAINT_PRIMARYKEY") ||
                code.startsWith("SQLITE_CONSTRAINT_UNIQUE")
                  ? Effect.fail(
                      new InvalidInput({
                        message: `Relationship type "${id}" already exists on this board.`,
                      }),
                    )
                  : undefined,
            );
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
