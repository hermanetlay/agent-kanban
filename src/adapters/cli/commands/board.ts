// Board commands (plan §4.2, Phase 4).
import { join } from "node:path";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { ConfirmationRequired } from "../../../client/errors.ts";
import type { Ctx } from "../context.ts";
import { okLine } from "../format/text.ts";
import { globals } from "../globals.ts";
import { boardOf, holderOf, toNumber } from "../input.ts";

// `globals.json` is a required presence flag in effect/cli; give it its default.
const commandGlobals = {
  ...globals,
  json: Flag.withDefault(globals.json, false),
};

const STORE_ENV_KEYS = [
  "KB_HOME",
  "XDG_DATA_HOME",
  "HOME",
  "XDG_CONFIG_HOME",
  "KB_SQLITE_LIB",
] as const;

/** The test entry point passes the run's env in `io.env`; the core reads the store path from process.env. */
// biome-ignore lint/suspicious/noExplicitAny: mirrors Ctx.use
export const withStoreEnv = <A>(
  ctx: Ctx,
  run: () => Effect.Effect<A, any, any>,
): Effect.Effect<A, any> =>
  Effect.suspend(() => {
    const saved = new Map<string, string | undefined>();
    for (const key of STORE_ENV_KEYS) {
      saved.set(key, process.env[key]);
      const value = ctx.io.env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    // Bun caches os.homedir() at startup, so pass a run's HOME through XDG_DATA_HOME.
    if (
      process.env.KB_HOME === undefined &&
      process.env.XDG_DATA_HOME === undefined &&
      process.env.HOME !== undefined &&
      process.env.HOME !== ""
    ) {
      process.env.XDG_DATA_HOME = join(process.env.HOME, ".local", "share");
    }
    return run().pipe(
      Effect.ensuring(
        Effect.sync(() => {
          for (const key of STORE_ENV_KEYS) {
            const value = saved.get(key);
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
          }
        }),
      ),
    ) as Effect.Effect<A, any>;
  });

// biome-ignore lint/suspicious/noExplicitAny: a list of commands of different input types
export const boardCommands = (
  ctx: Ctx,
): Command.Command<any, any, any, any, any>[] => {
  // biome-ignore lint/suspicious/noExplicitAny: mirrors Ctx.use
  const use = <A>(
    f: (
      client: Parameters<Parameters<Ctx["use"]>[0]>[0],
    ) => Effect.Effect<A, any, any>,
  ) => withStoreEnv(ctx, () => ctx.use(f));
  const create = Command.make(
    "create",
    { ...commandGlobals, name: Argument.String("name") },
    (i) =>
      Effect.gen(function* () {
        const r = yield* use((client) => client.createBoard({ name: i.name }));
        ctx.emit(i.json, r, (v) => okLine(`Created ${v.board_id}`));
      }),
  );

  const list = Command.make("list", { ...commandGlobals }, (i) =>
    Effect.gen(function* () {
      const r = yield* use((client) => client.listBoards());
      ctx.emit(i.json, r, (v) => v.map((b) => `${b.id}  ${b.name}`).join("\n"));
    }),
  );

  const rename = Command.make(
    "rename",
    {
      ...commandGlobals,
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
      ...commandGlobals,
      boardArg: Argument.String("board"),
      yes: Flag.withDefault(Flag.Boolean("yes"), false),
    },
    (i) =>
      Effect.gen(function* () {
        if (!i.yes) {
          if (!ctx.io.tty) {
            return yield* Effect.fail(
              new ConfirmationRequired({
                command: `kb board delete ${i.boardArg} --yes`,
              }),
            );
          }
          const page = yield* use((client) =>
            client.listTickets({ board: i.boardArg }),
          );
          for (const t of page.tickets) {
            ctx.io.stdout(
              `${t.id}  ${t.column}  ${t.title}${t.holder ? `  ${t.holder}` : ""}\n`,
            );
          }
          ctx.io.stdout("Delete? [y/N] ");
          const answer = (ctx.io.stdin.read() ?? "")
            .split(/\r?\n/)[0]
            ?.trim()
            .toLowerCase();
          if (answer !== "y" && answer !== "yes") {
            ctx.io.stdout("Cancelled.\n");
            return;
          }
        }
        const r = yield* use((client) =>
          client.deleteBoard({ board: i.boardArg }),
        );
        ctx.emit(i.json, r, (v) => okLine(`Deleted ${v.board_id}`));
      }),
  );

  const setStaleThreshold = Command.make(
    "set-stale-threshold",
    {
      ...commandGlobals,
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
    { ...commandGlobals },
    (i) =>
      Effect.gen(function* () {
        const board = boardOf(i, ctx.io.env);
        const holder = holderOf(i, ctx.io.env);
        const input = { holder, ...(board !== undefined ? { board } : {}) };
        const r = yield* use((client) => client.releaseBoardClaims(input));
        // TC-CLI-007 reads a release timestamp; the core claim record names it
        // `claimed_at`, so the CLI result also carries it as `released_at`.
        const released = r.map((c) => ({ ...c, released_at: c.claimed_at }));
        ctx.emit(i.json, released, (v) =>
          v.map((c) => `Released ${c.ticket_id} (was ${c.holder}).`).join("\n"),
        );
      }),
  );

  return [create, list, rename, remove, setStaleThreshold, releaseClaims];
};
