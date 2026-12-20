import { Clock, Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  bumpTaggedTicketsRev,
  claimedTicketsWithTags,
  deleteTags,
  listBoards,
  listBoardTags,
  listTickets,
  mergeTags,
  renameTag,
  tagExists,
} from "../queries/generated.ts";
import { Db } from "./db.ts";
import {
  BoardNotFound,
  BoardRequired,
  InvalidInput,
  TagExists,
  TagInUse,
  TagNotFound,
} from "./errors.ts";
import { Faults } from "./faults.ts";

// Tags (RFC-0003 section 2, Phase 7). Tags are rows per ticket, created on first
// use, lowercase, and scoped to a board.

// biome-ignore lint/suspicious/noExplicitAny: core service Effect channels are loosely typed across services
type Any = any;
type Core<A> = Effect.Effect<A, Any, Any>;

export interface TagSummary {
  readonly name: string;
  readonly tickets: number;
}

export interface ChangedTicket {
  readonly id: string;
}

export interface TagsShape {
  list: (input?: { board?: string | undefined }) => Core<TagSummary[]>;
  rename: (input: {
    board?: string | undefined;
    old: string;
    new: string;
  }) => Core<void>;
  merge: (input: {
    board?: string | undefined;
    tags: readonly string[];
    into: string;
  }) => Core<ChangedTicket[]>;
}

/** Tags (RFC-0003 §2). Phase 7 implements. */
export class Tags extends Context.Service<Tags, TagsShape>()("kb/Tags") {}

const TAG_NAME = /^[a-z0-9_-]{1,50}$/;

/** Lowercases a tag and checks it matches the allowed pattern (OQ-44, OQ-18). */
const normaliseTag = (raw: string): Effect.Effect<string, InvalidInput> =>
  Effect.gen(function* () {
    if (typeof raw !== "string")
      return yield* new InvalidInput({
        message: "A tag name must be a string.",
      });
    const name = raw.toLowerCase();
    if (!TAG_NAME.test(name))
      return yield* new InvalidInput({
        message: `Invalid tag name "${raw}": use 1 to 50 characters of a-z, 0-9, "-" and "_".`,
      });
    return name;
  });

const boardRefs = (boards: readonly { id: string; name: string }[]) =>
  boards.map((b) => ({ id: b.id, name: b.name }));

/** The board rule (FR2): given must exist; none resolves only when one board exists. */
const resolveBoard = (board: string | undefined | null) =>
  Effect.gen(function* () {
    const boards = yield* effect(listBoards);
    if (board !== undefined && board !== null) {
      const wanted = board.toUpperCase();
      const found = boards.find((b) => b.id.toUpperCase() === wanted);
      if (!found)
        return yield* new BoardNotFound({ boards: boardRefs(boards) });
      return found.id;
    }
    if (boards.length === 0) return yield* new BoardNotFound({ boards: [] });
    if (boards.length > 1)
      return yield* new BoardRequired({ boards: boardRefs(boards) });
    const only = boards[0];
    if (!only) return yield* new BoardNotFound({ boards: [] });
    return only.id;
  });

const nowIso = Effect.map(Clock.currentTimeMillis, (ms) =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"),
);

const SMALL_PAGE_ALL = 2_147_483_647;

export const TagsLive: Layer.Layer<Tags> = Layer.succeed(Tags, {
  list: (input = {}) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.read(
        Effect.gen(function* () {
          const boardId = yield* resolveBoard(input.board);
          const rows = yield* effect(listBoardTags, { board_id: boardId });
          return rows.map((r) => ({ name: r.tag, tickets: r.tickets }));
        }),
      );
    }),

  rename: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.write(
        Effect.gen(function* () {
          const boardId = yield* resolveBoard(input.board);
          const oldTag = yield* normaliseTag(input.old);
          const newTag = yield* normaliseTag(input.new);
          const oldExists = yield* effect(tagExists, {
            board_id: boardId,
            tag: oldTag,
          });
          if (!oldExists?.present)
            return yield* new TagNotFound({ tag: oldTag });
          const newExists = yield* effect(tagExists, {
            board_id: boardId,
            tag: newTag,
          });
          if (newExists?.present) return yield* new TagExists({ tag: newTag });
          const now = yield* nowIso;
          yield* effect(bumpTaggedTicketsRev, {
            now,
            board_id: boardId,
            tags: JSON.stringify([oldTag]),
          });
          yield* effect(renameTag, {
            board_id: boardId,
            old_tag: oldTag,
            new_tag: newTag,
          });
        }),
      );
    }),

  merge: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      const faults = yield* Faults;
      return yield* db.write(
        Effect.gen(function* () {
          const boardId = yield* resolveBoard(input.board);
          const into = yield* normaliseTag(input.into);
          const sources: string[] = [];
          for (const raw of input.tags) {
            const tag = yield* normaliseTag(raw);
            if (!sources.includes(tag)) sources.push(tag);
          }
          if (sources.includes(into))
            return yield* new InvalidInput({
              message: `Cannot merge tags into "${into}" when it is one of the tags being merged.`,
            });
          for (const tag of sources) {
            const exists = yield* effect(tagExists, {
              board_id: boardId,
              tag,
            });
            if (!exists?.present) return yield* new TagNotFound({ tag });
          }
          const tagsJson = JSON.stringify(sources);
          const claimed = yield* effect(claimedTicketsWithTags, {
            board_id: boardId,
            tags: tagsJson,
          });
          if (claimed.length > 0)
            return yield* new TagInUse({
              tickets: claimed.map((r) => ({
                ticket: r.ticket_id,
                holder: r.holder,
              })),
            });
          const now = yield* nowIso;
          const changed = yield* effect(listTickets, {
            now,
            board_id: boardId,
            include_archived: 1,
            column_id: null,
            tags: tagsJson,
            claimed: null,
            stale: null,
            cursor_position: -1,
            cursor_rank: "",
            cursor_id: "",
            limit: SMALL_PAGE_ALL,
          });
          yield* effect(mergeTags, {
            board_id: boardId,
            tags: tagsJson,
            into,
          });
          yield* faults.check("tags.merge.after-first-ticket");
          yield* effect(bumpTaggedTicketsRev, {
            now,
            board_id: boardId,
            tags: tagsJson,
          });
          yield* effect(deleteTags, {
            board_id: boardId,
            tags: tagsJson,
            into,
          });
          return changed.map((r) => ({ id: r.id }));
        }),
      );
    }),
});
