import { Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  addLink,
  findLinkEitherDirection,
  getTicket,
  listReltypes,
  listTicketLinks,
  removeLink,
} from "../queries/generated.ts";
import { Db } from "./db.ts";
import {
  InvalidInput,
  LinkNotFound,
  ReltypeNotFound,
  TicketNotFound,
} from "./errors.ts";
import { parseTicketId } from "./ids.ts";

// Ticket links (RFC-0003 section 2 and 4, Phase 8). A relationship type may be
// named by its canonical id or its inverse; links are stored in canonical form.

// biome-ignore lint/suspicious/noExplicitAny: core service Effect channels are loosely typed across services
type Any = any;
type Core<A> = Effect.Effect<A, Any, Any>;

/** The most links a ticket can have, counting both directions (FR7). */
export const LINKS_MAX = 100;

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

interface TicketRow {
  readonly id: string;
  readonly board_id: string;
  readonly archived: number;
}

interface NormalisedLink {
  readonly fromId: string;
  readonly toId: string;
  readonly canonicalType: string;
  readonly symmetric: boolean;
}

/** Resolves both tickets, the board and the relationship type for a link pair. */
const normaliseLink = (
  input: LinkInput,
): Effect.Effect<NormalisedLink, Any, Any> =>
  Effect.gen(function* () {
    const fromNorm = yield* parseTicketId(input.from);
    const toNorm = yield* parseTicketId(input.to);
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
    if (fromTicket.archived === 1)
      return yield* new InvalidInput({
        message: `Cannot link archived ticket ${fromTicket.id}.`,
      });
    if (toTicket.archived === 1)
      return yield* new InvalidInput({
        message: `Cannot link archived ticket ${toTicket.id}.`,
      });
    if (fromTicket.board_id !== toTicket.board_id)
      return yield* new InvalidInput({
        message: `Both tickets must be on the same board (${fromTicket.board_id} and ${toTicket.board_id}).`,
      });
    const reltypes = yield* effect(listReltypes, {
      board_id: fromTicket.board_id,
    });
    const row = reltypes.find(
      (r) => r.id === input.type || r.inverse === input.type,
    );
    if (!row) return yield* new ReltypeNotFound({ type: input.type });
    const flipped = row.id !== input.type;
    return {
      fromId: flipped ? toNorm : fromNorm,
      toId: flipped ? fromNorm : toNorm,
      canonicalType: row.id,
      symmetric: row.inverse === row.id,
    };
  });

/** The link as it is stored, if it is. A symmetric link may be stored either way round. */
const findStored = (link: NormalisedLink) =>
  effect(findLinkEitherDirection, {
    type: link.canonicalType,
    a: link.fromId,
    b: link.toId,
  }).pipe(
    Effect.map((rows) =>
      rows.find((row) => link.symmetric || row.from_id === link.fromId),
    ),
  );

export const LinksLive: Layer.Layer<Links> = Layer.succeed(Links, {
  link: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.write(
        Effect.gen(function* () {
          const link = yield* normaliseLink(input);
          const { fromId, toId, canonicalType: type } = link;
          if (!(yield* findStored(link))) {
            for (const id of [fromId, toId]) {
              const links = yield* effect(listTicketLinks, { id });
              if (links.length >= LINKS_MAX)
                return yield* new InvalidInput({
                  message: `Ticket ${id} already has ${LINKS_MAX} links, the most a ticket can have.`,
                });
            }
            yield* effect(addLink, { from_id: fromId, type, to_id: toId });
          }
          return { from: fromId, type, to: toId };
        }),
      );
    }),

  unlink: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.write(
        Effect.gen(function* () {
          const stored = yield* findStored(yield* normaliseLink(input));
          if (!stored) return yield* new LinkNotFound({ ...input });
          yield* effect(removeLink, { ...stored });
        }),
      );
    }),
});
