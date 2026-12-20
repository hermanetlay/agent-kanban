import { Clock, Context, Effect, Layer } from "effect";
import { effect } from "reylo/effect";
import {
  appendClaimLog,
  claimTicket,
  deleteClaim,
  getClaim,
  getTicket,
  listBoards,
  listClaimLog,
  reclaimTicket,
  releaseBoardClaims,
  releaseClaimByHolder,
} from "../queries/generated.ts";
import { Boards } from "./boards.ts";
import { Db } from "./db.ts";
import {
  AlreadyClaimed,
  BoardRequired,
  InvalidInput,
  NotClaimed,
  NotClaimHolder,
  TicketNotFound,
} from "./errors.ts";
import { Faults } from "./faults.ts";

// Claims and the claim log (RFC-0003 section 2 and 4, Phase 9). Staleness is
// computed at read time from the Clock and never stored.

// biome-ignore lint/suspicious/noExplicitAny: core service Effect channels are loosely typed across services
type Any = any;
type Core<A> = Effect.Effect<A, Any, Any>;

export interface ClaimRecord {
  readonly ticket_id: string;
  readonly holder: string;
  readonly claimed_at: string;
}

export interface ClaimHistoryEntry {
  readonly id: number;
  readonly ticket_id: string;
  readonly action: string;
  readonly holder: string;
  readonly performed_by: string;
  readonly at: string;
}

export interface ClaimsShape {
  claim: (input: { id: string; holder: string }) => Core<ClaimRecord>;
  release: (input: {
    id: string;
    holder: string;
    force?: boolean | undefined;
  }) => Core<ClaimRecord>;
  releaseBoard: (input: {
    board?: string | undefined;
    holder: string;
  }) => Core<ClaimRecord[]>;
  history: (input: { id: string }) => Core<ClaimHistoryEntry[]>;
}

/** Claims and the claim log (RFC-0003 §2). Phase 9 implements. */
export class Claims extends Context.Service<Claims, ClaimsShape>()(
  "kb/Claims",
) {}

const TICKET_ID = /^[A-Za-z]+\d+-[1-9]\d*$/;

const validateHolder = (holder: string): Effect.Effect<string, InvalidInput> =>
  Effect.gen(function* () {
    if (typeof holder !== "string" || holder.length === 0)
      return yield* new InvalidInput({
        message: "A holder is required; pass a non-empty holder.",
      });
    if (holder.length > 200)
      return yield* new InvalidInput({
        message: "The holder must be at most 200 characters.",
      });
    return holder;
  });

const normaliseTicketId = (id: string): Effect.Effect<string, InvalidInput> =>
  Effect.gen(function* () {
    if (typeof id !== "string" || !TICKET_ID.test(id))
      return yield* new InvalidInput({
        message: `Malformed ticket ID "${String(id)}".`,
      });
    return id.toUpperCase();
  });

const requireTicket = (rawId: string) =>
  Effect.gen(function* () {
    const id = yield* normaliseTicketId(rawId);
    const ticket = yield* effect(getTicket, { id });
    if (!ticket) return yield* new TicketNotFound({ id: rawId });
    return id;
  });

const nowIso = Effect.map(Clock.currentTimeMillis, (ms) =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"),
);

const appendLog = (
  ticket_id: string,
  action: string,
  holder: string,
  performed_by: string,
  at: string,
) => effect(appendClaimLog, { ticket_id, action, holder, performed_by, at });

type SqlErrorLike = {
  readonly _tag?: string;
  readonly reason?: {
    readonly _tag?: string;
    readonly message?: unknown;
    readonly cause?: {
      readonly code?: unknown;
      readonly errno?: unknown;
      readonly message?: unknown;
    };
  };
};

/** True for the claims primary-key conflict that means the ticket is already held. */
const isClaimConflict = (err: unknown): boolean => {
  const e = err as SqlErrorLike;
  if (!e || typeof e !== "object" || e._tag !== "SqlError") return false;
  if (e.reason?._tag !== "ConstraintError") return false;
  const code = e.reason.cause?.code ?? e.reason.cause?.errno;
  if (typeof code === "string")
    return code.startsWith("SQLITE_CONSTRAINT_PRIMARYKEY");
  if (typeof code === "number") return code === 1555;
  const message = `${e.reason?.message ?? ""} ${
    typeof e.reason?.cause?.message === "string" ? e.reason.cause.message : ""
  }`;
  return /PRIMARY KEY constraint failed.*claims|claims\.ticket_id/i.test(
    message,
  );
};

export const ClaimsLive: Layer.Layer<Claims> = Layer.succeed(Claims, {
  claim: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      const faults = yield* Faults;
      return yield* db.write(
        Effect.gen(function* () {
          const holder = yield* validateHolder(input.holder);
          const id = yield* requireTicket(input.id);
          const now = yield* nowIso;
          const outcome = yield* effect(claimTicket, {
            ticket_id: id,
            holder,
            now,
          }).pipe(
            Effect.matchEffect({
              onSuccess: (row) =>
                Effect.succeed({ kind: "inserted" as const, row }),
              onFailure: (err) =>
                isClaimConflict(err)
                  ? Effect.succeed({ kind: "conflict" as const })
                  : Effect.fail(err),
            }),
          );
          if (outcome.kind === "inserted") {
            yield* faults.check("claims.claim.after-insert");
            yield* appendLog(id, "claim", holder, holder, now);
            return {
              ticket_id: outcome.row.ticket_id,
              holder: outcome.row.holder,
              claimed_at: outcome.row.claimed_at,
            };
          }
          const existing = yield* effect(getClaim, { now, ticket_id: id });
          if (!existing)
            return yield* Effect.die(
              new Error(`claim conflict without a claim row for ${id}`),
            );
          if (existing.holder === holder) {
            const updated = yield* effect(reclaimTicket, {
              now,
              ticket_id: id,
              holder,
            });
            yield* faults.check("claims.reclaim.after-update");
            yield* appendLog(id, "re-claim", holder, holder, now);
            return {
              ticket_id: updated?.ticket_id ?? id,
              holder: updated?.holder ?? holder,
              claimed_at: updated?.claimed_at ?? now,
            };
          }
          return yield* new AlreadyClaimed({
            holder: existing.holder,
            claimed_at: existing.claimed_at,
            stale: Boolean(existing.stale),
          });
        }),
      );
    }),

  release: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      const faults = yield* Faults;
      return yield* db.write(
        Effect.gen(function* () {
          const holder = yield* validateHolder(input.holder);
          const id = yield* requireTicket(input.id);
          const now = yield* nowIso;
          const existing = yield* effect(getClaim, { now, ticket_id: id });
          if (!existing) return yield* new NotClaimed({ id: input.id });
          const force = input.force === true;
          if (!force && existing.holder !== holder)
            return yield* new NotClaimHolder({ holder: existing.holder });
          const deleted = force
            ? yield* effect(deleteClaim, { ticket_id: id })
            : yield* effect(releaseClaimByHolder, {
                ticket_id: id,
                holder,
              });
          if (!deleted) return yield* new NotClaimed({ id: input.id });
          yield* faults.check("claims.release.after-delete");
          yield* appendLog(
            id,
            force ? "force-release" : "release",
            deleted.holder,
            holder,
            now,
          );
          return {
            ticket_id: deleted.ticket_id,
            holder: deleted.holder,
            claimed_at: deleted.claimed_at,
          };
        }),
      );
    }),

  releaseBoard: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      const faults = yield* Faults;
      return yield* db.write(
        Effect.gen(function* () {
          const holder = yield* validateHolder(input.holder);
          const boards = yield* Boards;
          // Unlike the board rule elsewhere, releaseBoard always needs an explicit
          // board: even a single-board store gets BoardRequired.
          if (input.board === undefined || input.board === null) {
            const rows = yield* effect(listBoards);
            const refs = rows.map((b) => ({ id: b.id, name: b.name }));
            return yield* new BoardRequired({ boards: refs });
          }
          const boardId = yield* boards.resolve({ board: input.board });
          const now = yield* nowIso;
          const released = yield* effect(releaseBoardClaims, {
            board_id: boardId,
          });
          // RETURNING row order is unspecified; sort by ticket_id so claim_log
          // ids and which claim is the "second" one for the fault are deterministic.
          const rows = [...released].sort((a, b) =>
            a.ticket_id < b.ticket_id ? -1 : a.ticket_id > b.ticket_id ? 1 : 0,
          );
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            if (!row) continue;
            yield* appendLog(
              row.ticket_id,
              "force-release",
              row.holder,
              holder,
              now,
            );
            if (i === 1)
              yield* faults.check("claims.releaseBoard.after-second");
          }
          return rows.map((r) => ({
            ticket_id: r.ticket_id,
            holder: r.holder,
            claimed_at: r.claimed_at,
          }));
        }),
      );
    }),

  history: (input) =>
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.read(
        Effect.gen(function* () {
          const id = yield* requireTicket(input.id);
          return yield* effect(listClaimLog, { ticket_id: id });
        }),
      );
    }),
});
