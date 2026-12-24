// KanbanClient service (RFC-0004). Thin: each method calls one core service method.
// `operations` (operations.ts) holds the input and output Schemas the adapters share.
import { Database } from "bun:sqlite";
import { BunServices } from "@effect/platform-bun";
import { Context, Effect, Layer } from "effect";
import pinnedSqliteVersionText from "../../sqlite.version" with {
  type: "text",
};
import { Boards, type BoardsShape } from "../core/boards.ts";
import { Claims, type ClaimsShape } from "../core/claims.ts";
import { mapSqlErrors } from "../core/db.ts";
import type { DbBusy, DbCorrupt, NotAStore } from "../core/errors.ts";
import { CoreLive } from "../core/layers.ts";
import { Links, type LinksShape } from "../core/links.ts";
import { CURRENT } from "../core/migrations.ts";
import { Query, type QueryShape } from "../core/query.ts";
import { storedVersion } from "../core/schema-version.ts";
import { Tags, type TagsShape } from "../core/tags.ts";
import { Tickets, type TicketsShape } from "../core/tickets.ts";

export { version } from "../version.ts";
export {
  type OperationName,
  operations,
  type Surface,
  toolNameOf,
} from "./operations.ts";
export const contractVersion = 1;

export interface SqliteStatus {
  readonly version: string;
  readonly pinned: boolean;
}

export interface SchemaStatus {
  readonly stored: number;
  readonly expected: number;
  readonly state: "ok" | "outdated" | "too_new";
  readonly sqlite?: SqliteStatus;
}

export interface SchemaStatusInput {
  readonly sqlite?: boolean;
}

const pinnedSqliteVersion = /^version=(.+)$/m
  .exec(pinnedSqliteVersionText)?.[1]
  ?.trim();

const sqliteStatus = (): SqliteStatus => {
  const db = new Database(":memory:");
  try {
    const row = db.query("select sqlite_version() as v").get() as {
      v?: string;
    } | null;
    const loaded = row?.v ?? "";
    const lib = process.env.KB_SQLITE_LIB;
    const executable = import.meta.dir.startsWith("/$bunfs");
    const pinned =
      pinnedSqliteVersion !== undefined &&
      loaded === pinnedSqliteVersion &&
      ((lib !== undefined && lib.length > 0) || executable);
    return { version: loaded, pinned };
  } finally {
    db.close();
  }
};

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
  readonly listAllTickets: QueryShape["listAll"];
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
  readonly schemaStatus: (
    input?: SchemaStatusInput,
  ) => Effect.Effect<SchemaStatus, DbBusy | DbCorrupt | NotAStore, never>;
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
      const schemaStatus: KanbanClientShape["schemaStatus"] = (input) =>
        (storedVersion as Effect.Effect<number, NotAStore>).pipe(
          Effect.map((stored) => ({
            stored,
            expected: CURRENT,
            state:
              stored === CURRENT
                ? ("ok" as const)
                : stored < CURRENT
                  ? ("outdated" as const)
                  : ("too_new" as const),
            ...(input?.sqlite === true ? { sqlite: sqliteStatus() } : {}),
          })),
          mapSqlErrors(false),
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
        listAllTickets: query.listAll,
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
export const KanbanClientLive: Layer.Layer<KanbanClient, unknown, never> =
  KanbanClient.local.pipe(
    Layer.provideMerge(
      // biome-ignore lint/suspicious/noExplicitAny: CoreLive is the merged core layer (typed loosely in core/layers.ts)
      (CoreLive as Layer.Layer<any, any, any>).pipe(
        Layer.provide(BunServices.layer),
      ),
    ),
  ) as Layer.Layer<KanbanClient, unknown, never>;
