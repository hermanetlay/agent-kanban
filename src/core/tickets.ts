import { Clock, Context, Effect, Layer, Option } from "effect";
import type { SqlClient, SqlError } from "effect/sql";
import { effect } from "reylo/effect";
import {
  addTag,
  appendClaimLog,
  bumpTicketRev,
  createTicket,
  deleteClaim,
  deleteTicketClaimLog,
  getClaim,
  getTicket,
  getTicketBody,
  insertTicketBody,
  listColumnRanks,
  listReltypes,
  listTicketLinks,
  listTicketTags,
  moveTicket,
  nextTicketNumber,
  purgeTicket,
  removeTag,
  setTicketArchived,
  setTicketBody,
  updateTicketTitle,
} from "../queries/generated.ts";
import { Boards } from "./boards.ts";
import { Db } from "./db.ts";
import {
  type BoardNotFound,
  type BoardRequired,
  ColumnNotFound,
  type CycleDetected,
  type DbBusy,
  type DbCorrupt,
  InvalidInput,
  type LinkNotFound,
  type ReltypeNotFound,
  TicketChanged,
  TicketNotFound,
} from "./errors.ts";
import { Faults } from "./faults.ts";
import { Links } from "./links.ts";
import { Markdown, type TemplateBoard } from "./markdown.ts";
import { rankBetween } from "./ranks.ts";

// RFC-0002 §5 size limits (OQ-18).
const TITLE_MAX = 200;
const BODY_MAX_BYTES = 64 * 1024;
const TAGS_MAX = 20;
const LINKS_MAX = 100;
const TAG_PATTERN = /^[a-z0-9_-]{1,50}$/;

export interface TicketLinkView {
  readonly type: string;
  readonly to: string;
}

export interface TicketClaimView {
  readonly holder: string;
  readonly claimed_at: string;
  readonly stale: boolean;
}

export interface TicketView {
  readonly id: string;
  readonly board: string;
  readonly number: number;
  readonly title: string;
  readonly column: string;
  readonly rank: string;
  readonly archived: boolean;
  readonly rev: number;
  readonly created: string;
  readonly updated: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly links: readonly TicketLinkView[];
  readonly claim: TicketClaimView | null;
}

export interface CreateTicketInput {
  readonly title: string;
  readonly body?: string;
  readonly column?: string;
  readonly tags?: readonly string[];
  readonly links?: readonly TicketLinkView[];
  readonly before?: string;
  readonly after?: string;
  readonly board?: string;
}

export interface UpdateTicketInput {
  readonly id: string;
  readonly title?: string;
  readonly body?: string;
  readonly tags_add?: readonly string[];
  readonly tags_remove?: readonly string[];
}

export interface MoveTicketInput {
  readonly id: string;
  readonly column?: string;
  readonly before?: string;
  readonly after?: string;
}

export interface GetTicketInput {
  readonly id: string;
}

export interface IdTicketInput {
  readonly id: string;
}

export interface CreateFromMarkdownInput {
  readonly text: string;
  readonly board?: string;
}

export interface UpdateFromMarkdownInput {
  readonly id: string;
  readonly text: string;
  readonly force?: boolean;
}

export interface TemplateInput {
  readonly board?: string;
}

export type TicketError =
  | InvalidInput
  | TicketNotFound
  | ColumnNotFound
  | TicketChanged
  | BoardRequired
  | BoardNotFound
  | ReltypeNotFound
  | CycleDetected
  | LinkNotFound
  | DbBusy
  | DbCorrupt
  | SqlError.SqlError;

export type TicketDeps = Db | Faults | Boards | Links;

export interface TicketsShape {
  create: (
    input: CreateTicketInput,
  ) => Effect.Effect<TicketView, TicketError, TicketDeps>;
  get: (
    input: GetTicketInput,
  ) => Effect.Effect<TicketView, TicketError, TicketDeps>;
  update: (
    input: UpdateTicketInput,
  ) => Effect.Effect<TicketView, TicketError, TicketDeps>;
  move: (
    input: MoveTicketInput,
  ) => Effect.Effect<TicketView, TicketError, TicketDeps>;
  archive: (
    input: IdTicketInput,
  ) => Effect.Effect<TicketView, TicketError, TicketDeps>;
  purge: (
    input: IdTicketInput,
  ) => Effect.Effect<string, TicketError, TicketDeps>;
  createFromMarkdown: (
    input: CreateFromMarkdownInput,
  ) => Effect.Effect<
    { readonly ticket: TicketView; readonly warnings: readonly string[] },
    TicketError,
    TicketDeps
  >;
  updateFromMarkdown: (
    input: UpdateFromMarkdownInput,
  ) => Effect.Effect<
    { readonly ticket: TicketView; readonly warnings: readonly string[] },
    TicketError,
    TicketDeps
  >;
  export: (
    input: IdTicketInput,
  ) => Effect.Effect<string, TicketError, TicketDeps>;
  template: (
    input: TemplateInput,
  ) => Effect.Effect<string, TicketError, TicketDeps>;
}

/** Tickets (RFC-0003 §2). Phases 6 and 11 implement. */
export class Tickets extends Context.Service<Tickets, TicketsShape>()(
  "kb/Tickets",
) {}

interface TicketRow {
  readonly id: string;
  readonly board_id: string;
  readonly number: number;
  readonly title: string;
  readonly column_id: string;
  readonly rank: string;
  readonly archived: number;
  readonly rev: number;
  readonly created: string;
  readonly updated: string;
}

interface LoadedTicket {
  readonly row: TicketRow;
  readonly view: TicketView;
}

interface ColumnInfo {
  readonly id: string;
  readonly name?: string;
  readonly auto_release?: number | boolean;
}

const nowIso = (): Effect.Effect<string> =>
  Effect.map(Clock.currentTimeMillis, (ms) =>
    new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"),
  );

const parseTicketId = (raw: unknown): Effect.Effect<string, InvalidInput> => {
  if (typeof raw !== "string" || raw.length === 0)
    return Effect.fail(
      new InvalidInput({ message: "A ticket ID is required." }),
    );
  const match = /^([A-Za-z][A-Za-z0-9]*)-([1-9][0-9]*)$/.exec(raw);
  if (!match)
    return Effect.fail(
      new InvalidInput({ message: `Malformed ticket ID "${raw}".` }),
    );
  return Effect.succeed(
    `${(match[1] as string).toUpperCase()}-${match[2] as string}`,
  );
};

const requireTitle = (raw: unknown): Effect.Effect<string, InvalidInput> => {
  if (raw === undefined)
    return Effect.fail(new InvalidInput({ message: "A title is required." }));
  if (typeof raw !== "string")
    return Effect.fail(
      new InvalidInput({ message: "A title must be a string." }),
    );
  if (raw.trim() === "")
    return Effect.fail(new InvalidInput({ message: "A title is required." }));
  if ([...raw].length > TITLE_MAX)
    return Effect.fail(
      new InvalidInput({
        message: `A title can be at most ${TITLE_MAX} characters.`,
      }),
    );
  return Effect.succeed(raw);
};

const optionalTitle = (
  raw: unknown,
): Effect.Effect<string | undefined, InvalidInput> =>
  raw === undefined ? Effect.succeed(undefined) : requireTitle(raw);

const validateBody = (raw: unknown): Effect.Effect<string, InvalidInput> => {
  if (typeof raw !== "string")
    return Effect.fail(
      new InvalidInput({ message: "A body must be a string." }),
    );
  if (new TextEncoder().encode(raw).length > BODY_MAX_BYTES)
    return Effect.fail(
      new InvalidInput({
        message: "A ticket body can be at most 64 KiB.",
      }),
    );
  return Effect.succeed(raw);
};

const normalizeTag = (raw: unknown): Effect.Effect<string, InvalidInput> => {
  if (typeof raw !== "string")
    return Effect.fail(
      new InvalidInput({ message: "A tag must be a string." }),
    );
  const tag = raw.toLowerCase();
  if (!TAG_PATTERN.test(tag))
    return Effect.fail(
      new InvalidInput({
        message: `Invalid tag "${raw}": use 1 to 50 characters of a-z, 0-9, - and _.`,
      }),
    );
  return Effect.succeed(tag);
};

const normalizeTagList = (
  raw: unknown,
): Effect.Effect<string[], InvalidInput> =>
  Effect.gen(function* () {
    if (!Array.isArray(raw))
      return yield* Effect.fail(
        new InvalidInput({ message: "Tags must be a list." }),
      );
    const out: string[] = [];
    for (const value of raw) {
      const tag = yield* normalizeTag(value);
      if (!out.includes(tag)) out.push(tag);
    }
    if (out.length > TAGS_MAX)
      return yield* Effect.fail(
        new InvalidInput({
          message: `A ticket can have at most ${TAGS_MAX} tags.`,
        }),
      );
    return out;
  });

const validateLinksInput = (
  raw: unknown,
): Effect.Effect<readonly TicketLinkView[], InvalidInput> =>
  Effect.gen(function* () {
    if (raw === undefined) return [];
    if (!Array.isArray(raw))
      return yield* Effect.fail(
        new InvalidInput({ message: "Links must be a list." }),
      );
    if (raw.length > LINKS_MAX)
      return yield* Effect.fail(
        new InvalidInput({
          message: `A ticket can have at most ${LINKS_MAX} links.`,
        }),
      );
    const out: TicketLinkView[] = [];
    for (const value of raw) {
      const link = value as { type?: unknown; to?: unknown } | null;
      if (
        link === null ||
        typeof link !== "object" ||
        typeof link.type !== "string" ||
        link.type.length === 0 ||
        typeof link.to !== "string" ||
        link.to.length === 0
      )
        return yield* Effect.fail(
          new InvalidInput({
            message: "Each link needs a type and a ticket ID in to.",
          }),
        );
      out.push({ type: link.type, to: link.to });
    }
    return out;
  });

const loadTicket = (
  rawId: unknown,
): Effect.Effect<
  LoadedTicket,
  InvalidInput | TicketNotFound | SqlError.SqlError,
  SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    const id = yield* parseTicketId(rawId);
    const row = yield* effect(getTicket, { id });
    if (!row) return yield* Effect.fail(new TicketNotFound({ id }));
    const now = yield* nowIso();
    const bodyRow = yield* effect(getTicketBody, { ticket_id: id });
    const tagRows = yield* effect(listTicketTags, { ticket_id: id });
    const reltypes = (yield* effect(listReltypes, {
      board_id: row.board_id,
    })) as ReadonlyArray<{ id: string; inverse: string }>;
    const inverseByType = new Map(reltypes.map((r) => [r.id, r.inverse]));
    const linkRows = yield* effect(listTicketLinks, { id });
    const links: TicketLinkView[] = linkRows.map((l) =>
      l.direction === "out"
        ? { type: l.type, to: l.other_id }
        : { type: inverseByType.get(l.type) ?? l.type, to: l.other_id },
    );
    const claimRow = yield* effect(getClaim, { ticket_id: id, now });
    const view: TicketView = {
      id: row.id,
      board: row.board_id,
      number: row.number,
      title: row.title,
      column: row.column_id,
      rank: row.rank,
      archived: Boolean(row.archived),
      rev: row.rev,
      created: row.created,
      updated: row.updated,
      body: bodyRow?.body ?? "",
      tags: tagRows.map((t) => t.tag),
      links,
      claim: claimRow
        ? {
            holder: claimRow.holder,
            claimed_at: claimRow.claimed_at,
            stale: Boolean(claimRow.stale),
          }
        : null,
    };
    return { row, view };
  });

const listColumns = (
  boardId: string,
): Effect.Effect<readonly ColumnInfo[], TicketError, Boards | Db | Faults> =>
  Effect.gen(function* () {
    const boards = yield* Boards;
    return (yield* boards.listColumns({
      board: boardId,
    })) as readonly ColumnInfo[];
  });

const resolveNeighbour = (
  rawId: unknown,
  targetColumn: string,
  selfId: string | undefined,
): Effect.Effect<
  { id: string; rank: string },
  InvalidInput | TicketNotFound | SqlError.SqlError,
  SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    const id = yield* parseTicketId(rawId);
    if (selfId !== undefined && id === selfId)
      return yield* Effect.fail(
        new InvalidInput({
          message: "A ticket cannot be placed before or after itself.",
        }),
      );
    const row = yield* effect(getTicket, { id });
    if (!row) return yield* Effect.fail(new TicketNotFound({ id }));
    if (row.column_id !== targetColumn)
      return yield* Effect.fail(
        new InvalidInput({
          message: `Ticket ${id} is not in column "${targetColumn}".`,
        }),
      );
    return { id, rank: row.rank };
  });

const rankBeforeOrAfter = (
  neighbourRank: string,
  position: "before" | "after",
  ranks: readonly string[],
): string => {
  if (position === "before") {
    const prev =
      ranks
        .filter((r) => r < neighbourRank)
        .sort()
        .at(-1) ?? null;
    return rankBetween(prev, neighbourRank);
  }
  const next =
    ranks
      .filter((r) => r > neighbourRank)
      .sort()
      .at(0) ?? null;
  return rankBetween(neighbourRank, next);
};

const createInTx = (
  input: CreateTicketInput,
): Effect.Effect<
  TicketView,
  TicketError,
  Boards | Db | Links | Faults | SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    const title = yield* requireTitle(input.title);
    const body =
      input.body === undefined ? "" : yield* validateBody(input.body);
    const tags =
      input.tags === undefined ? [] : yield* normalizeTagList(input.tags);
    const linkInputs = yield* validateLinksInput(input.links);
    if (input.before !== undefined && input.after !== undefined)
      return yield* Effect.fail(
        new InvalidInput({
          message: "Give at most one of before and after.",
        }),
      );

    const boards = yield* Boards;
    const boardRef = input.board === undefined ? {} : { board: input.board };
    const boardId = (yield* boards.resolve(boardRef)) as string;
    const columns = yield* listColumns(boardId);
    let targetColumn: ColumnInfo | undefined;
    if (input.column === undefined) {
      targetColumn = columns[0];
    } else {
      if (typeof input.column !== "string")
        return yield* Effect.fail(
          new InvalidInput({ message: "A column ID must be a string." }),
        );
      targetColumn = columns.find((c) => c.id === input.column);
    }
    if (targetColumn === undefined)
      return yield* Effect.fail(
        new ColumnNotFound({ column: input.column ?? "" }),
      );

    const ranks = (yield* effect(listColumnRanks, {
      board_id: boardId,
      column_id: targetColumn.id,
    })).map((r) => r.rank);
    let rank: string;
    if (input.before !== undefined || input.after !== undefined) {
      const before = input.before !== undefined;
      const neighbour = yield* resolveNeighbour(
        before ? input.before : input.after,
        targetColumn.id,
        undefined,
      );
      rank = rankBeforeOrAfter(
        neighbour.rank,
        before ? "before" : "after",
        ranks,
      );
    } else {
      const first = ranks.length > 0 ? ([...ranks].sort()[0] ?? null) : null;
      rank = rankBetween(null, first);
    }

    const now = yield* nowIso();
    const numberRow = yield* effect(nextTicketNumber, { id: boardId });
    if (!numberRow)
      return yield* Effect.die(
        new Error(`board ${boardId} vanished before assigning a ticket number`),
      );
    const number = numberRow.next_number;
    const id = `${boardId}-${number}`;
    yield* effect(createTicket, {
      id,
      board_id: boardId,
      number,
      title,
      column_id: targetColumn.id,
      rank,
      now,
    });
    const faults = yield* Faults;
    yield* faults.check("tickets.create.after-ticket-insert");
    yield* effect(insertTicketBody, { ticket_id: id, body });
    for (const tag of tags)
      yield* effect(addTag, { board_id: boardId, ticket_id: id, tag });
    const links = yield* Links;
    for (const link of linkInputs)
      yield* links.link({ from: id, type: link.type, to: link.to });
    yield* faults.check("tickets.create.after-links");
    return (yield* loadTicket(id)).view;
  });

interface UpdatePatch {
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  readonly finalTags?: ReadonlySet<string> | undefined;
}

const applyUpdate = (
  loaded: LoadedTicket,
  patch: UpdatePatch,
  now: string,
): Effect.Effect<boolean, TicketError, Faults | SqlClient.SqlClient> =>
  Effect.gen(function* () {
    const { row, view } = loaded;
    const currentTags = new Set(view.tags);
    const finalTags = patch.finalTags ?? currentTags;
    const titleChanged = patch.title !== undefined && patch.title !== row.title;
    const bodyChanged = patch.body !== undefined && patch.body !== view.body;
    let tagsChanged = finalTags.size !== currentTags.size;
    if (!tagsChanged) {
      for (const tag of finalTags) {
        if (!currentTags.has(tag)) {
          tagsChanged = true;
          break;
        }
      }
    }
    if (!titleChanged && !bodyChanged && !tagsChanged) return false;

    if (bodyChanged)
      yield* effect(setTicketBody, {
        body: patch.body as string,
        ticket_id: row.id,
      });
    const faults = yield* Faults;
    yield* faults.check("tickets.update.after-body");
    if (titleChanged)
      yield* effect(updateTicketTitle, {
        title: patch.title as string,
        now,
        id: row.id,
      });
    else yield* effect(bumpTicketRev, { now, id: row.id });
    const toAdd = [...finalTags].filter((tag) => !currentTags.has(tag));
    const toRemove = [...currentTags].filter((tag) => !finalTags.has(tag));
    for (const tag of toAdd)
      yield* effect(addTag, {
        board_id: row.board_id,
        ticket_id: row.id,
        tag,
      });
    for (const tag of toRemove)
      yield* effect(removeTag, { ticket_id: row.id, tag });
    return true;
  });

const updateInTx = (
  input: UpdateTicketInput,
): Effect.Effect<TicketView, TicketError, Faults | SqlClient.SqlClient> =>
  Effect.gen(function* () {
    const loaded = yield* loadTicket(input.id);
    const title = yield* optionalTitle(input.title);
    const body =
      input.body === undefined ? undefined : yield* validateBody(input.body);
    const add =
      input.tags_add === undefined
        ? []
        : yield* normalizeTagList(input.tags_add);
    const remove =
      input.tags_remove === undefined
        ? []
        : yield* normalizeTagList(input.tags_remove);
    const finalTags = new Set(loaded.view.tags);
    for (const tag of add) finalTags.add(tag);
    for (const tag of remove) finalTags.delete(tag);
    if (finalTags.size > TAGS_MAX)
      return yield* Effect.fail(
        new InvalidInput({
          message: `A ticket can have at most ${TAGS_MAX} tags.`,
        }),
      );
    const now = yield* nowIso();
    const changed = yield* applyUpdate(loaded, { title, body, finalTags }, now);
    return changed ? (yield* loadTicket(loaded.row.id)).view : loaded.view;
  });

const moveInTx = (
  input: MoveTicketInput,
): Effect.Effect<
  TicketView,
  TicketError,
  Boards | Db | Faults | SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    if (Object.hasOwn(input, "position"))
      return yield* Effect.fail(
        new InvalidInput({
          message: "move takes column, before or after; there is no position.",
        }),
      );
    if (input.before !== undefined && input.after !== undefined)
      return yield* Effect.fail(
        new InvalidInput({
          message: "Give at most one of before and after.",
        }),
      );
    const loaded = yield* loadTicket(input.id);
    const { row } = loaded;
    if (input.column !== undefined && typeof input.column !== "string")
      return yield* Effect.fail(
        new InvalidInput({ message: "A column ID must be a string." }),
      );
    const columns = yield* listColumns(row.board_id);
    const targetColumnId = input.column ?? row.column_id;
    const targetColumn = columns.find((c) => c.id === targetColumnId);
    if (targetColumn === undefined)
      return yield* Effect.fail(new ColumnNotFound({ column: targetColumnId }));

    const ranks = (yield* effect(listColumnRanks, {
      board_id: row.board_id,
      column_id: targetColumnId,
    }))
      .filter((r) => r.id !== row.id)
      .map((r) => r.rank);
    let rank: string;
    if (input.before !== undefined || input.after !== undefined) {
      const before = input.before !== undefined;
      const neighbour = yield* resolveNeighbour(
        before ? input.before : input.after,
        targetColumnId,
        row.id,
      );
      rank = rankBeforeOrAfter(
        neighbour.rank,
        before ? "before" : "after",
        ranks,
      );
    } else {
      const all = [
        ...ranks,
        ...(targetColumnId === row.column_id ? [row.rank] : []),
      ];
      const last = all.length > 0 ? ([...all].sort().at(-1) ?? null) : null;
      rank = rankBetween(last, null);
    }

    const now = yield* nowIso();
    // The existing move query sets updated = :now; pass the old value so a
    // move/reorder leaves updated alone (RFC-0002 §4, OQ-15).
    yield* effect(moveTicket, {
      column_id: targetColumnId,
      rank,
      now: row.updated,
      id: row.id,
    });
    if (targetColumnId !== row.column_id && targetColumn.auto_release) {
      const removed = yield* effect(deleteClaim, { ticket_id: row.id });
      if (removed) {
        const faults = yield* Faults;
        yield* faults.check("tickets.move.after-claim-delete");
        yield* effect(appendClaimLog, {
          ticket_id: row.id,
          action: "auto-release",
          holder: removed.holder,
          performed_by: removed.holder,
          at: now,
        });
      }
    }
    return (yield* loadTicket(row.id)).view;
  });

const sameLinks = (
  a: readonly TicketLinkView[],
  b: readonly TicketLinkView[],
): boolean => {
  if (a.length !== b.length) return false;
  const key = (l: TicketLinkView) => `${l.type}\u0000${l.to}`;
  const ak = a.map(key).sort();
  const bk = b.map(key).sort();
  return ak.every((k, i) => k === bk[i]);
};

const updateFromMarkdownInTx = (
  input: UpdateFromMarkdownInput,
): Effect.Effect<
  { readonly ticket: TicketView; readonly warnings: readonly string[] },
  TicketError,
  Faults | SqlClient.SqlClient
> =>
  Effect.gen(function* () {
    const loaded = yield* loadTicket(input.id);
    if (typeof input.text !== "string")
      return yield* Effect.fail(
        new InvalidInput({ message: "Markdown text must be a string." }),
      );
    const parsed = yield* Markdown.parse(input.text);
    if (parsed.id !== undefined && parsed.id.toUpperCase() !== loaded.row.id)
      return yield* Effect.fail(
        new InvalidInput({
          message: `Markdown id "${parsed.id}" does not match ticket ${loaded.row.id}.`,
        }),
      );
    if (
      input.force !== true &&
      parsed.rev !== undefined &&
      parsed.rev !== loaded.row.rev
    )
      return yield* Effect.fail(
        new TicketChanged({
          expected_rev: parsed.rev,
          current_rev: loaded.row.rev,
        }),
      );
    const warnings: string[] = [...parsed.warnings];
    if (parsed.column !== undefined && parsed.column !== loaded.view.column)
      warnings.push(
        `Ignoring column "${parsed.column}": tickets change columns with move, not markdown.`,
      );
    if (
      parsed.links !== undefined &&
      !sameLinks(parsed.links, loaded.view.links)
    )
      warnings.push(
        "Ignoring links: links change with link and unlink, not markdown.",
      );
    if (
      parsed.archived !== undefined &&
      parsed.archived !== loaded.view.archived
    )
      warnings.push(
        "Ignoring archived: a ticket cannot be archived or unarchived through markdown.",
      );

    const title = yield* optionalTitle(parsed.title);
    const body = yield* validateBody(parsed.body);
    const finalTags =
      parsed.tags === undefined
        ? undefined
        : new Set(yield* normalizeTagList(parsed.tags));
    const now = yield* nowIso();
    const changed = yield* applyUpdate(loaded, { title, body, finalTags }, now);
    const ticket = changed
      ? (yield* loadTicket(loaded.row.id)).view
      : loaded.view;
    return { ticket, warnings };
  });

const create: TicketsShape["create"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.write(createInTx(input));
  });

const get: TicketsShape["get"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.read(
      Effect.map(loadTicket(input.id), (loaded) => loaded.view),
    );
  });

const update: TicketsShape["update"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.write(updateInTx(input));
  });

const move: TicketsShape["move"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.write(moveInTx(input));
  });

const archive: TicketsShape["archive"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.write(
      Effect.gen(function* () {
        const loaded = yield* loadTicket(input.id);
        if (loaded.view.archived) return loaded.view;
        // Keep updated unchanged (RFC-0002 §4, OQ-15) by passing its old value.
        yield* effect(setTicketArchived, {
          id: loaded.row.id,
          archived: 1,
          now: loaded.row.updated,
        });
        return (yield* loadTicket(loaded.row.id)).view;
      }),
    );
  });

const purge: TicketsShape["purge"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.write(
      Effect.gen(function* () {
        const loaded = yield* loadTicket(input.id);
        yield* effect(deleteTicketClaimLog, { ticket_id: loaded.row.id });
        yield* effect(purgeTicket, { id: loaded.row.id });
        const faults = yield* Faults;
        yield* faults.check("tickets.purge.after-body-delete");
        return loaded.row.id;
      }),
    );
  });

const createFromMarkdown: TicketsShape["createFromMarkdown"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.write(
      Effect.gen(function* () {
        if (typeof input.text !== "string")
          return yield* Effect.fail(
            new InvalidInput({ message: "Markdown text must be a string." }),
          );
        const parsed = yield* Markdown.parseCreate(input.text);
        const createInput: CreateTicketInput = {
          title: parsed.title,
          body: parsed.body,
          ...(parsed.column === undefined ? {} : { column: parsed.column }),
          ...(parsed.tags === undefined ? {} : { tags: parsed.tags }),
          ...(parsed.links === undefined ? {} : { links: parsed.links }),
          ...(input.board === undefined ? {} : { board: input.board }),
        };
        const ticket = yield* createInTx(createInput);
        return { ticket, warnings: parsed.warnings };
      }),
    );
  });

const updateFromMarkdown: TicketsShape["updateFromMarkdown"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.write(updateFromMarkdownInTx(input));
  });

const exportTicket: TicketsShape["export"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.read(
      Effect.gen(function* () {
        const loaded = yield* loadTicket(input.id);
        return Markdown.write({
          id: loaded.row.id,
          rev: loaded.row.rev,
          title: loaded.row.title,
          column: loaded.row.column_id,
          tags: loaded.view.tags,
          links: loaded.view.links,
          archived: loaded.view.archived,
          created: loaded.row.created,
          updated: loaded.row.updated,
          body: loaded.view.body,
        });
      }),
    );
  });

const template: TicketsShape["template"] = (input) =>
  Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.read(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const ref = input.board === undefined ? {} : { board: input.board };
        const resolved = (yield* boards.resolveForTemplate(
          ref,
        )) as Option.Option<string>;
        if (Option.isNone(resolved))
          return Markdown.template({ board: Option.none() });
        const boardId = resolved.value;
        const columns = (yield* boards.listColumns({
          board: boardId,
        })) as readonly ColumnInfo[];
        const relTypes = (yield* boards.listRelTypes({
          board: boardId,
        })) as readonly { id: string; inverse?: string }[];
        const defaultColumn = columns[0]?.id;
        const board: TemplateBoard = {
          id: boardId,
          columns: columns.map((c) => ({
            id: c.id,
            ...(c.name === undefined ? {} : { name: c.name }),
          })),
          ...(defaultColumn === undefined ? {} : { defaultColumn }),
          relTypes: relTypes.map((r) => ({
            id: r.id,
            ...(r.inverse === undefined ? {} : { inverse: r.inverse }),
          })),
        };
        return Markdown.template({ board: Option.some(board) });
      }),
    );
  });

export const TicketsLive: Layer.Layer<Tickets> = Layer.succeed(Tickets, {
  create,
  get,
  update,
  move,
  archive,
  purge,
  createFromMarkdown,
  updateFromMarkdown,
  export: exportTicket,
  template,
});
