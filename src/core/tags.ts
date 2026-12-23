import { Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  addTag,
  bumpTicketRev,
  claimedTicketsWithTag,
  deleteTag as deleteTagQuery,
  listBoardTags,
  listTagTickets,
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
          const tagged = yield* effect(listTagTickets, {
            board_id: boardId,
            tag,
          });
          if (tagged.length === 0) return yield* new TagNotFound({ tag });
          if (replaceWith === tag)
            return yield* new InvalidInput({
              message: `The replacement tag cannot be the tag being deleted ("${tag}").`,
            });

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
          for (const [i, { id }] of tagged.entries()) {
            // A ticket that already has the replacement keeps it once.
            if (replaceWith !== undefined)
              yield* effect(addTag, {
                board_id: boardId,
                ticket_id: id,
                tag: replaceWith,
              });
            yield* effect(bumpTicketRev, { now, id });
            if (i === 0) yield* faults.check("tags.delete.after-first-ticket");
          }
          yield* effect(deleteTagQuery, { board_id: boardId, tag });
          return tagged.map(({ id }) => ({ id }));
        }),
      );
    }),
});
