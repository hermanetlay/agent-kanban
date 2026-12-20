import { Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  addLink,
  blockingPath,
  findLinkEitherDirection,
  getTicket,
  listReltypes,
  removeLink,
} from "../queries/generated.ts";
import { Db } from "./db.ts";
import {
  CycleDetected,
  InvalidInput,
  LinkNotFound,
  ReltypeNotFound,
  TicketNotFound,
} from "./errors.ts";

// Ticket links (RFC-0003 section 2 and 4, Phase 8). A relationship type may be
// named by its canonical id or its inverse; links are stored in canonical form.

// biome-ignore lint/suspicious/noExplicitAny: core service Effect channels are loosely typed across services
type Any = any;
type Core<A> = Effect.Effect<A, Any, Any>;

export interface LinkInput {
  readonly from: string;
  readonly type: string;
  readonly to: string;
}

export interface LinkRef {
  readonly from: string;
  readonly type: string;
  readonly to: string;
}

export interface LinksShape {
  link: (input: LinkInput) => Core<LinkRef>;
  unlink: (input: LinkInput) => Core<void>;
}

/** Ticket links (RFC-0003 §2). Phase 8 implements. */
export class Links extends Context.Service<Links, LinksShape>()("kb/Links") {}

const TICKET_ID = /^[A-Za-z]+\d+-[1-9]\d*$/;

/** Validates a ticket ID shape and returns its canonical uppercase form (OQ-19). */
const normaliseTicketId = (id: string): Effect.Effect<string, InvalidInput> =>
  Effect.gen(function* () {
    if (typeof id !== "string" || !TICKET_ID.test(id))
      return yield* new InvalidInput({
        message: `Malformed ticket ID "${String(id)}".`,
      });
    return id.toUpperCase();
  });

interface TicketRow {
  readonly id: string;
  readonly board_id: string;
  readonly archived: number;
}

interface NormalisedLink {
  readonly boardId: string;
  readonly fromId: string;
  readonly toId: string;
  readonly canonicalType: string;
  readonly symmetric: boolean;
  readonly blocking: boolean;
}

/** Resolves both tickets, the board and the relationship type for a link pair. */
const normaliseLink = (
  input: LinkInput,
): Effect.Effect<NormalisedLink, Any, Any> =>
  Effect.gen(function* () {
    const fromNorm = yield* normaliseTicketId(input.from);
    const toNorm = yield* normaliseTicketId(input.to);
    if (fromNorm === toNorm)
      return yield* new InvalidInput({
        message: `A ticket cannot link to itself (${input.from}).`,
      });
    const fromTicket = (yield* effect(getTicket, {
      id: fromNorm,
    })) as TicketRow | null | undefined;
    if (!fromTicket) return yield* new TicketNotFound({ id: input.from });
    const toTicket = (yield* effect(getTicket, {
      id: toNorm,
    })) as TicketRow | null | undefined;
    if (!toTicket) return yield* new TicketNotFound({ id: input.to });
    if (fromTicket.board_id !== toTicket.board_id)
      return yield* new InvalidInput({
        message: `Both tickets must be on the same board (${fromTicket.board_id} and ${toTicket.board_id}).`,
      });
    const boardId = fromTicket.board_id;
    const reltypes = yield* effect(listReltypes, { board_id: boardId });
    const row = reltypes.find(
      (r) => r.id === input.type || r.inverse === input.type,
    );
    if (!row) return yield* new ReltypeNotFound({ type: input.type });
    const flipped = row.id !== input.type;
    return {
      boardId,
      fromId: flipped ? toNorm : fromNorm,
      toId: flipped ? fromNorm : toNorm,
      canonicalType: row.id,
      symmetric: row.inverse === row.id,
      blocking: row.blocking === 1,
    };
  });

const notFound = (input: LinkInput) =>
  new LinkNotFound({
    from: input.from,
    type: input.type,
    to: input.to,
  });

export const LinksLive: Layer.Layer<Links> = Layer.succeed(Links, {
  link: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.write(
        Effect.gen(function* () {
          const norm = yield* normaliseLink(input);
          if (norm.symmetric) {
            const existing = yield* effect(findLinkEitherDirection, {
              type: norm.canonicalType,
              a: norm.fromId,
              b: norm.toId,
            });
            if (existing.length > 0)
              return {
                from: norm.fromId,
                type: norm.canonicalType,
                to: norm.toId,
              };
          }
          if (norm.blocking) {
            // Adding from -> to closes a cycle exactly when to already reaches from.
            const cycle = yield* effect(blockingPath, {
              board_id: norm.boardId,
              start: norm.toId,
              target: norm.fromId,
            });
            if (cycle) {
              const path = cycle.path
                .split(",")
                .filter((part) => part.length > 0);
              return yield* new CycleDetected({ path });
            }
          }
          const inserted = yield* effect(addLink, {
            from_id: norm.fromId,
            type: norm.canonicalType,
            to_id: norm.toId,
          });
          return {
            from: inserted?.from_id ?? norm.fromId,
            type: inserted?.type ?? norm.canonicalType,
            to: inserted?.to_id ?? norm.toId,
          };
        }),
      );
    }),

  unlink: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.write(
        Effect.gen(function* () {
          const norm = yield* normaliseLink(input);
          const candidates = yield* effect(findLinkEitherDirection, {
            type: norm.canonicalType,
            a: norm.fromId,
            b: norm.toId,
          });
          if (norm.symmetric) {
            if (candidates.length === 0) return yield* notFound(input);
            for (const row of candidates)
              yield* effect(removeLink, {
                from_id: row.from_id,
                type: row.type,
                to_id: row.to_id,
              });
            return;
          }
          const exact = candidates.find(
            (r) =>
              r.from_id === norm.fromId &&
              r.type === norm.canonicalType &&
              r.to_id === norm.toId,
          );
          if (!exact) return yield* notFound(input);
          yield* effect(removeLink, {
            from_id: exact.from_id,
            type: exact.type,
            to_id: exact.to_id,
          });
        }),
      );
    }),
});
