import { Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  addTag,
  bumpTicketRev,
  claimedTicketsWithTag,
  deleteTag as deleteTagQuery,
  listBoardTags,
  listTickets,
  tagExists,
} from "../queries/generated.ts";
import { Boards } from "./boards.ts";
import { Db } from "./db.ts";
import { InvalidInput, TagInUse, TagNotFound } from "./errors.ts";
import { Faults } from "./faults.ts";
import { normaliseTag } from "./tag-name.ts";
import { nowIso } from "./time.ts";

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
  delete: (input: {
    board?: string | undefined;
    tag: string;
    replace_with?: string | undefined;
  }) => Core<ChangedTicket[]>;
}

/** Tags (RFC-0003 §2). Phase 7 implements. */
export class Tags extends Context.Service<Tags, TagsShape>()("kb/Tags") {}

const SMALL_PAGE_ALL = 2_147_483_647;

export const TagsLive: Layer.Layer<Tags> = Layer.succeed(Tags, {
  list: (input = {}) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.read(
        Effect.gen(function* () {
          const boards = yield* Boards;
          const boardId = yield* boards.resolve({ board: input.board });
          const rows = yield* effect(listBoardTags, { board_id: boardId });
          return rows.map((r) => ({ name: r.tag, tickets: r.tickets }));
        }),
      );
    }),

  delete: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      const faults = yield* Faults;
      return yield* db.write(
        Effect.gen(function* () {
          const boards = yield* Boards;
          const boardId = yield* boards.resolve({ board: input.board });
          const tag = yield* normaliseTag(input.tag);
          const replaceWith =
            input.replace_with === undefined
              ? undefined
              : yield* normaliseTag(input.replace_with);
          const exists = yield* effect(tagExists, {
            board_id: boardId,
            tag,
          });
          if (!exists?.present) return yield* new TagNotFound({ tag });
          if (replaceWith === tag)
            return yield* new InvalidInput({
              message: `The replacement tag cannot be the tag being deleted ("${tag}").`,
            });

          const tagsJson = JSON.stringify([tag]);
          const claimed = yield* effect(claimedTicketsWithTag, {
            board_id: boardId,
            tag,
          });
          if (claimed.length > 0)
            return yield* new TagInUse({
              tickets: claimed.map((r) => ({
                ticket: r.ticket_id,
                holder: r.holder,
              })),
            });

          const now = yield* nowIso;
          const listTagged = (archived: number) =>
            effect(listTickets, {
              now,
              board_id: boardId,
              archived,
              column_id: null,
              tags: tagsJson,
              claimed: null,
              stale: null,
              cursor_position: -1,
              cursor_rank: "",
              cursor_id: "",
              limit: SMALL_PAGE_ALL,
            });
          // Archived and non-archived lists never mix (OQ-55); fetch both for
          // the changed-tickets result, in the same board order as before.
          const changed = [
            ...(yield* listTagged(0)),
            ...(yield* listTagged(1)),
          ].sort(
            (a, b) =>
              a.column_position - b.column_position ||
              (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0) ||
              (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
          );

          for (let i = 0; i < changed.length; i++) {
            const row = changed[i] as (typeof changed)[number];
            if (replaceWith !== undefined && !row.tags.includes(replaceWith)) {
              yield* effect(addTag, {
                board_id: boardId,
                ticket_id: row.id,
                tag: replaceWith,
              });
            }
            yield* effect(bumpTicketRev, { now, id: row.id });
            if (i === 0) yield* faults.check("tags.delete.after-first-ticket");
          }
          yield* effect(deleteTagQuery, { board_id: boardId, tag });
          return changed.map((r) => ({ id: r.id }));
        }),
      );
    }),
});
