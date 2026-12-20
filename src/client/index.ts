// KanbanClient service (RFC-0004). Thin: each method calls one core service method.
// No Schemas yet (the contract is a later task); the CLI parses its own flags.
import { BunServices } from "@effect/platform-bun";
import { Context, Effect, Layer } from "effect";
import { type BoardsShape, Boards } from "../core/boards.ts";
import { type ClaimsShape, Claims } from "../core/claims.ts";
import { CoreLive } from "../core/layers.ts";
import { type LinksShape, Links } from "../core/links.ts";
import { CURRENT } from "../core/migrations.ts";
import { type QueryShape, Query } from "../core/query.ts";
import { storedVersion } from "../core/schema-version.ts";
import { type TagsShape, Tags } from "../core/tags.ts";
import { type TicketsShape, Tickets } from "../core/tickets.ts";

export { version } from "../version.ts";
export const contractVersion = 1;

export interface SchemaStatus {
  readonly stored: number;
  readonly expected: number;
  readonly state: "ok" | "outdated" | "too_new";
}

export interface KanbanClientShape {
  readonly createBoard: BoardsShape["create"];
  readonly listBoards: BoardsShape["list"];
  readonly renameBoard: BoardsShape["rename"];
  readonly deleteBoard: BoardsShape["delete"];
  readonly setStaleThreshold: BoardsShape["setStaleThreshold"];
  readonly releaseBoardClaims: ClaimsShape["releaseBoard"];
  readonly listColumns: BoardsShape["listColumns"];
  readonly addColumn: BoardsShape["addColumn"];
  readonly renameColumn: BoardsShape["renameColumn"];
  readonly removeColumn: BoardsShape["removeColumn"];
  readonly reorderColumn: BoardsShape["reorderColumn"];
  readonly setColumnFlags: BoardsShape["setColumnFlags"];
  readonly listRelTypes: BoardsShape["listRelTypes"];
  readonly addRelType: BoardsShape["addRelType"];
  readonly removeRelType: BoardsShape["removeRelType"];
  readonly listTickets: QueryShape["list"];
  readonly getTicket: TicketsShape["get"];
  readonly createTicket: TicketsShape["create"];
  readonly updateTicket: TicketsShape["update"];
  readonly moveTicket: TicketsShape["move"];
  readonly archiveTicket: TicketsShape["archive"];
  readonly purgeTicket: TicketsShape["purge"];
  readonly claimTicket: ClaimsShape["claim"];
  readonly releaseTicket: ClaimsShape["release"];
  readonly getClaimHistory: ClaimsShape["history"];
  readonly linkTickets: LinksShape["link"];
  readonly unlinkTickets: LinksShape["unlink"];
  readonly listTags: TagsShape["list"];
  readonly deleteTag: TagsShape["delete"];
  readonly exportTicket: TicketsShape["export"];
  readonly ticketTemplate: TicketsShape["template"];
  readonly createFromMarkdown: TicketsShape["createFromMarkdown"];
  readonly updateFromMarkdown: TicketsShape["updateFromMarkdown"];
  readonly schemaStatus: () => Effect.Effect<SchemaStatus, never, never>;
}

export class KanbanClient extends Context.Service<
  KanbanClient,
  KanbanClientShape
>()("kb/KanbanClient") {
  /** The only implementation: calls the core services in this process (RFC-0004 §8). */
  static readonly local: Layer.Layer<
    KanbanClient,
    never,
    Boards | Tickets | Tags | Links | Claims | Query
  > = Layer.effect(
    KanbanClient,
    Effect.gen(function* () {
      const boards = yield* Boards;
      const tickets = yield* Tickets;
      const tags = yield* Tags;
      const links = yield* Links;
      const claims = yield* Claims;
      const query = yield* Query;
      // Runs outside Db.read: it must work when the versions differ (RFC-0004 §4).
      const schemaStatus: KanbanClientShape["schemaStatus"] = () =>
        (storedVersion as Effect.Effect<number>).pipe(
          Effect.map((stored) => ({
            stored,
            expected: CURRENT,
            state:
              stored === CURRENT
                ? ("ok" as const)
                : stored < CURRENT
                  ? ("outdated" as const)
                  : ("too_new" as const),
          })),
          Effect.orDie,
        );
      return {
        createBoard: boards.create,
        listBoards: boards.list,
        renameBoard: boards.rename,
        deleteBoard: boards.delete,
        setStaleThreshold: boards.setStaleThreshold,
        releaseBoardClaims: claims.releaseBoard,
        listColumns: boards.listColumns,
        addColumn: boards.addColumn,
        renameColumn: boards.renameColumn,
        removeColumn: boards.removeColumn,
        reorderColumn: boards.reorderColumn,
        setColumnFlags: boards.setColumnFlags,
        listRelTypes: boards.listRelTypes,
        addRelType: boards.addRelType,
        removeRelType: boards.removeRelType,
        listTickets: query.list,
        getTicket: tickets.get,
        createTicket: tickets.create,
        updateTicket: tickets.update,
        moveTicket: tickets.move,
        archiveTicket: tickets.archive,
        purgeTicket: tickets.purge,
        claimTicket: claims.claim,
        releaseTicket: claims.release,
        getClaimHistory: claims.history,
        linkTickets: links.link,
        unlinkTickets: links.unlink,
        listTags: tags.list,
        deleteTag: tags.delete,
        exportTicket: tickets.export,
        ticketTemplate: tickets.template,
        createFromMarkdown: tickets.createFromMarkdown,
        updateFromMarkdown: tickets.updateFromMarkdown,
        schemaStatus,
      };
    }),
  );
}

/** KanbanClient.local over the real core and the Bun platform services: what `main.ts` and the CLI use. */
export const KanbanClientLive: Layer.Layer<KanbanClient, unknown, never> = (
  KanbanClient.local as Layer.Layer<any, any, any>
).pipe(
  // biome-ignore lint/suspicious/noExplicitAny: CoreLive is the merged core layer (typed loosely in core/layers.ts)
  // provideMerge keeps the core services visible: client methods yield Db et al. at call time.
  Layer.provideMerge(
    (CoreLive as Layer.Layer<any, any, any>).pipe(
      Layer.provide(BunServices.layer),
    ),
  ),
) as Layer.Layer<KanbanClient, unknown, never>;
