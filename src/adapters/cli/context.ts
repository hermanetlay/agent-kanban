// What every command handler gets: the io, the client, and ways to print a result.
import { join } from "node:path";
import { Effect, type Layer } from "effect";
import type { Command } from "effect/cli";
import { KanbanClient, type KanbanClientShape } from "../../client/index.ts";
import { jsonLine } from "./format/json.ts";
import type { CliIo } from "./io.ts";

// biome-ignore lint/suspicious/noExplicitAny: the error channel is open: tagged errors and defects
export type OpenEffect<A, R = never> = Effect.Effect<A, any, R>;
// biome-ignore lint/suspicious/noExplicitAny: the requirement stays open until the client layer is provided
export type OpenRun<A> = OpenEffect<A, any>;

// biome-ignore lint/suspicious/noExplicitAny: commands of different input types in one list
export type AnyCommand = Command.Command<any, any, any, any, any>;

export interface Ctx {
  readonly io: CliIo;
  /** Run `f` with the client. The core layer is built here, only when a command runs. */
  readonly use: <A>(
    f: (client: KanbanClientShape) => OpenRun<A>,
  ) => OpenEffect<A>;
  /** Print a success result: JSON when piped or `--json`, else `text(value)`. */
  readonly emit: <A>(json: boolean, value: A, text: (v: A) => string) => void;
}

const STORE_ENV_KEYS = [
  "KB_HOME",
  "XDG_DATA_HOME",
  "HOME",
  "XDG_CONFIG_HOME",
  "KB_SQLITE_LIB",
] as const;

/** The test entry point passes the run's env in `io.env`; the core reads the store path from process.env. */
export const withStoreEnv = <A>(
  ctx: { io: CliIo },
  run: () => OpenEffect<A>,
): OpenEffect<A> =>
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
    );
  });

export const makeCtx = (
  io: CliIo,
  layer: Layer.Layer<KanbanClient, unknown>,
): Ctx => ({
  io,
  use: <A>(f: (client: KanbanClientShape) => OpenRun<A>): OpenEffect<A> =>
    withStoreEnv(
      { io },
      () =>
        Effect.gen(function* () {
          const client = yield* KanbanClient;
          return yield* f(client);
        }).pipe(Effect.provide(layer)) as unknown as OpenEffect<A>,
    ),
  emit: (json, value, text) => {
    if (json || !io.tty) io.stdout(jsonLine(value));
    else io.stdout(`${text(value)}\n`);
  },
});
