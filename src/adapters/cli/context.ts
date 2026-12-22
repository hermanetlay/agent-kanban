// What every command handler gets: the io, the client, and ways to print a result.
import { Effect, type Layer } from "effect";
import type { Command } from "effect/cli";
import { KanbanClient, type KanbanClientShape } from "../../client/index.ts";
import { withStoreEnv } from "../../client/store-env.ts";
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

export const makeCtx = (
  io: CliIo,
  layer: Layer.Layer<KanbanClient, unknown>,
): Ctx => ({
  io,
  use: <A>(f: (client: KanbanClientShape) => OpenRun<A>): OpenEffect<A> =>
    withStoreEnv(io.env, () =>
      Effect.gen(function* () {
        const client = yield* KanbanClient;
        return yield* f(client);
      }).pipe(Effect.provide(layer)),
    ) as unknown as OpenEffect<A>,
  emit: (json, value, text) => {
    if (json || !io.tty) io.stdout(jsonLine(value));
    else io.stdout(`${text(value)}\n`);
  },
});
