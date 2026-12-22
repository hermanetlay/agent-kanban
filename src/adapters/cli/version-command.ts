// `kb --version` (RFC-0005 §7, plan Phase 3): prints the version block, exit 0.
// Not a command: `run` calls this before parsing the arguments.
import { Cause, Effect, Exit } from "effect";
import {
  contractVersion,
  KanbanClientLive,
  version,
} from "../../client/index.ts";
import { withStoreEnv } from "../../client/store-env.ts";
import { makeCtx } from "./context.ts";
import {
  formatDefect,
  formatError,
  InvalidInputError,
} from "./format/errors.ts";
import { jsonLine } from "./format/json.ts";
import type { CliIo } from "./io.ts";

const isTagged = (e: unknown): e is { code: string; message: string } =>
  typeof e === "object" &&
  e !== null &&
  typeof (e as { code?: unknown }).code === "string" &&
  typeof (e as { message?: unknown }).message === "string";

export const runVersion = async (io: CliIo, json: boolean): Promise<number> => {
  const ctx = makeCtx(io, io.client ?? KanbanClientLive);
  const exit = await Effect.runPromiseExit(
    withStoreEnv(
      io.env,
      () =>
        ctx.use((client) =>
          client.schemaStatus({ sqlite: true }),
        ) as Effect.Effect<
          // biome-ignore lint/suspicious/noExplicitAny: the status shape is checked at run time
          any
        >,
    ),
  );
  if (Exit.isFailure(exit)) {
    const error = Cause.squash(exit.cause);
    if (error instanceof InvalidInputError || isTagged(error))
      return formatError(error, io, json);
    return formatDefect(error, io, json);
  }
  const status = exit.value as {
    readonly expected: number;
    readonly stored: number;
    readonly sqlite?: { readonly version: string; readonly pinned: boolean };
  };
  const sqlite = status.sqlite ?? { version: "unknown", pinned: false };
  if (json || !io.tty) {
    io.stdout(
      jsonLine({
        kb: version,
        contract: contractVersion,
        schema: { expected: status.expected, stored: status.stored },
        sqlite,
      }),
    );
  } else {
    const lines = [
      `kb ${version}`,
      `contract ${contractVersion}`,
      `schema expected ${status.expected} stored ${status.stored}`,
      `sqlite ${sqlite.version} ${sqlite.pinned ? "pinned" : "not pinned"}`,
    ];
    io.stdout(`${lines.join("\n")}\n`);
  }
  return 0;
};
