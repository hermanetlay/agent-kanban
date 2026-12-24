// Board commands (plan §4.2, Phase 4).
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { withStoreEnv } from "../../../client/store-env.ts";
import { confirm } from "../confirm.ts";
import type { AnyCommand, Ctx, OpenRun } from "../context.ts";
import { boardDeleteText, okLine } from "../format/text.ts";
import { asHolder, globals, onBoard } from "../globals.ts";
import { holderOf, opt, toNumber } from "../input.ts";

export const boardCommands = (ctx: Ctx): AnyCommand[] => {
  const use = <A>(
    f: (client: Parameters<Parameters<Ctx["use"]>[0]>[0]) => OpenRun<A>,
  ) => withStoreEnv(ctx.io.env, () => ctx.use(f));
  const create = Command.make(
    "create",
    { ...globals, name: Argument.String("name") },
    (i) =>
      Effect.gen(function* () {
        const r = yield* use((client) => client.createBoard({ name: i.name }));
        ctx.emit(i.json, r, (v) => okLine(`Created ${v.board_id}`));
      }),
  );

  const list = Command.make("list", globals, (i) =>
    Effect.gen(function* () {
      const r = yield* use((client) => client.listBoards());
      ctx.emit(i.json, r, (v) => v.map((b) => `${b.id}  ${b.name}`).join("\n"));
    }),
  );

  const rename = Command.make(
    "rename",
    {
      ...globals,
      boardArg: Argument.String("board"),
      name: Argument.String("name"),
    },
    (i) =>
      Effect.gen(function* () {
        const r = yield* use((client) =>
          client.renameBoard({ board: i.boardArg, name: i.name }),
        );
        ctx.emit(i.json, r, (v) =>
          okLine(`Renamed ${v.board_id} to ${v.name}`),
        );
      }),
  );

  const remove = Command.make(
    "delete",
    {
      ...globals,
      boardArg: Argument.String("board"),
      yes: Flag.withDefault(Flag.Boolean("yes"), false),
    },
    (i) =>
      Effect.gen(function* () {
        const proceed = yield* confirm(ctx, {
          yes: i.yes,
          json: i.json,
          command: `kb board delete ${i.boardArg}`,
          detail: () =>
            use((client) =>
              Effect.gen(function* () {
                const board = i.boardArg;
                const active = yield* client.listAllTickets({ board });
                const archived = yield* client.listAllTickets({
                  board,
                  archived: true,
                });
                const id = i.boardArg.toUpperCase();
                const boards = yield* client.listBoards();
                const name = boards.find((b) => b.id === id)?.name ?? "";
                return boardDeleteText(
                  { id, name },
                  active.tickets,
                  archived.tickets,
                );
              }),
            ),
        });
        if (!proceed) return;
        const r = yield* use((client) =>
          client.deleteBoard({ board: i.boardArg }),
        );
        ctx.emit(i.json, r, (v) => okLine(`Deleted ${v.board_id}`));
      }),
  );

  const setStaleThreshold = Command.make(
    "set-stale-threshold",
    {
      ...globals,
      boardArg: Argument.String("board"),
      minutes: Argument.String("minutes"),
    },
    (i) =>
      Effect.gen(function* () {
        const minutes = toNumber(i.minutes);
        const r = yield* use((client) =>
          client.setStaleThreshold({
            board: i.boardArg,
            minutes: minutes as number,
          }),
        );
        ctx.emit(i.json, r, (v) =>
          okLine(
            `Stale threshold for ${v.board} is ${v.stale_threshold_minutes} minutes`,
          ),
        );
      }),
  );

  const releaseClaims = Command.make(
    "release-claims",
    { ...onBoard, ...asHolder },
    (i) =>
      Effect.gen(function* () {
        const holder = holderOf(i, ctx.io.env);
        // Never from KB_BOARD: it stops everybody on the board.
        const board = opt(i.board);
        const input = { holder, ...(board !== undefined ? { board } : {}) };
        const released = yield* use((client) =>
          client.releaseBoardClaims(input),
        );
        ctx.emit(i.json, released, (v) =>
          v.map((c) => `Released ${c.ticket_id} (was ${c.holder}).`).join("\n"),
        );
      }),
  );

  return [create, list, rename, remove, setStaleThreshold, releaseClaims];
};
