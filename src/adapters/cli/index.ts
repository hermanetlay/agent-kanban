// CLI adapter on effect/cli (RFC-0005). `run` never rejects: every failure is an exit code.
import { BunServices } from "@effect/platform-bun";
import { Cause, Effect, Exit, Layer, Logger } from "effect";
import { CliConfig, CliError, CliOutput, Command } from "effect/cli";
import {
  KanbanClientLive,
  type OperationName,
  operations,
} from "../../client/index.ts";
import { makeCtx, type OpenEffect } from "./context.ts";
import {
  formatDefect,
  formatError,
  InvalidInputError,
} from "./format/errors.ts";
import type { CliIo } from "./io.ts";
import { buildProgram } from "./program.ts";
import { printVersion } from "./version-command.ts";

export type { CliIo } from "./io.ts";

/**
 * The client operations the CLI commands call (RFC-0004 §9). The test in
 * `test/unit/cli-command-operations.test.ts` checks this list against the command files.
 */
export const commandOperations: readonly OperationName[] = [
  "addColumn",
  "addRelType",
  "archiveTicket",
  "claimTicket",
  "createBoard",
  "createFromMarkdown",
  "createTicket",
  "deleteBoard",
  "deleteTag",
  "exportTicket",
  "getClaimHistory",
  "getTicket",
  "linkTickets",
  "listAllTickets",
  "listBoards",
  "listColumns",
  "listRelTypes",
  "listTags",
  "listTickets",
  "moveTicket",
  "purgeTicket",
  "releaseBoardClaims",
  "releaseTicket",
  "removeColumn",
  "removeRelType",
  "renameBoard",
  "renameColumn",
  "reorderColumn",
  "schemaStatus",
  "setColumnFlags",
  "setStaleThreshold",
  "ticketTemplate",
  "unlinkTickets",
  "updateFromMarkdown",
  "updateTicket",
];

/** Test-only (OQ-46): the Schema a command's input is parsed into, the contract's own. */
export const parserTarget = (operation: OperationName) =>
  operations[operation].input;

const HELP = `kb: agent-friendly kanban board

Usage: kb <command> [flags]

Commands:
  board      create, list, rename, delete, set-stale-threshold, release-claims
  column     list, add, rename, remove, reorder, set-flags
  reltype    list, add, remove
  ticket     list, stale, get, create, update, move, claim, release, history,
             link, unlink, archive, purge, export, template
  tag        list, delete
  migrate    reserved; not available in this version
  mcp        start the MCP server on stdio

Shared flags:
  --board <id>    the board, for commands on a whole board (or KB_BOARD)
  --as <name>     the holder, for claim, release and release-claims (or KB_AGENT)
  --json          print JSON
  --version       print versions
  --help          print this help
`;

// Library output (help, parse errors) is never printed: `run` owns all output.
// The library's own flags (--help, --version, --wizard, --completions, --log-level)
// are off: it would take them out of the arguments even where a value belongs, so
// `--body --version` would print the version and create nothing.
const library = Layer.mergeAll(
  Layer.succeed(CliOutput.Presenter, { present: () => Effect.void }),
  CliConfig.layer({ builtIns: [] }),
);

/** The first flag that the command does not have. */
const unknownFlag = (error: CliError.CliError): string | undefined =>
  (error._tag === "ShowHelp" ? error.errors : [error]).find(
    (e) => e._tag === "UnrecognizedOption",
  )?.option;

/** The `--help` or `--version` that stands where a flag can stand, not where a value belongs. */
const requested = (
  error: CliError.CliError,
): "help" | "version" | undefined => {
  const errors = error._tag === "ShowHelp" ? error.errors : [error];
  if (errors.some((e) => e._tag === "InvalidValue")) return undefined;
  const has = (...names: string[]) =>
    errors.some(
      (e) => e._tag === "UnrecognizedOption" && names.includes(e.option),
    );
  return has("--help", "-h")
    ? "help"
    : has("--version")
      ? "version"
      : undefined;
};

// Warnings (for example a source build without the pinned SQLite) go to stderr (RFC-0005 §4).
// Other log levels are dropped: fiber-failure logs would pollute the JSON on stderr.
const warnings = (io: CliIo) =>
  Logger.layer([
    Logger.make((options) => {
      if (options.logLevel !== "Warn") return;
      const m = options.message;
      io.stderr(`${Array.isArray(m) ? m.map(String).join(" ") : String(m)}\n`);
    }),
  ]);

const isTagged = (e: unknown): e is { code: string; message: string } =>
  typeof e === "object" &&
  e !== null &&
  typeof (e as { code?: unknown }).code === "string" &&
  typeof (e as { message?: unknown }).message === "string";

export const run = async (argv: string[], io: CliIo): Promise<number> => {
  const json = argv.includes("--json");
  const help = Effect.sync(() => io.stdout(HELP));
  const ctx = makeCtx(io, io.client ?? KanbanClientLive);
  const program = Command.runWith(buildProgram(ctx, help), {
    // The library shows this only in its own --version, which is off: see `library`.
    version: "",
  })(argv).pipe(
    Effect.catch((error: unknown): OpenEffect<void> => {
      if (!CliError.isCliError(error)) return Effect.fail(error);
      const request = requested(error);
      if (request === "help") return help;
      if (request === "version") return printVersion(ctx, json);
      const flag = unknownFlag(error);
      return Effect.fail(
        new InvalidInputError(
          argv[0] === "mcp"
            ? "kb mcp takes no flags. Set KB_BOARD and KB_AGENT instead."
            : flag !== undefined
              ? `This command has no flag ${flag}. Run kb --help.`
              : "Unknown command or bad arguments. Run kb --help.",
        ),
      );
    }),
  );
  const exit = await Effect.runPromiseExit(
    (program as Effect.Effect<void, unknown>).pipe(
      Effect.provide(Layer.mergeAll(BunServices.layer, library, warnings(io))),
    ) as Effect.Effect<void, unknown>,
  );
  if (Exit.isSuccess(exit)) return 0;
  const error = Cause.squash(exit.cause);
  if (error instanceof InvalidInputError || isTagged(error))
    return formatError(error, io, json);
  return formatDefect(error, io, json);
};
