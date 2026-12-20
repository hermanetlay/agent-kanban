// What every command handler gets: the io, the client, and ways to print a result.
import { Effect, Layer } from "effect";
import { KanbanClient, type KanbanClientShape } from "../../client/index.ts";
import { jsonLine } from "./format/json.ts";
import type { CliIo } from "./io.ts";

export interface Ctx {
  readonly io: CliIo;
  /** Run `f` with the client. The core layer is built here, only when a command runs. */
  // biome-ignore lint/suspicious/noExplicitAny: the error channel is open: tagged errors and defects
  readonly use: <A>(
    f: (client: KanbanClientShape) => Effect.Effect<A, any, any>,
  ) => Effect.Effect<A, any>;
  /** Print a success result: JSON when piped or `--json`, else `text(value)`. */
  readonly emit: <A>(json: boolean, value: A, text: (v: A) => string) => void;
}

export const makeCtx = (
  io: CliIo,
  layer: Layer.Layer<KanbanClient, unknown>,
): Ctx => ({
  io,
  use: (f) =>
    // biome-ignore lint/suspicious/noExplicitAny: the requirement is satisfied by `layer`
    Effect.gen(function* () {
      const client = yield* KanbanClient;
      return yield* f(client);
    }).pipe(Effect.provide(layer)) as any,
  emit: (json, value, text) => {
    if (json || !io.tty) io.stdout(jsonLine(value));
    else io.stdout(`${text(value)}\n`);
  },
});
