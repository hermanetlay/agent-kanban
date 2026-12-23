// The command tree (plan §4.2) on effect/cli.
// Spike result (2026-12-20), the four questions of plan Phase 2:
//  1. The parser runs on an argv array: `Command.runWith(root, {version})(argv)`.
//  2. Help output goes through `CliOutput.Presenter`; we never print library output: `run` handles
//     `--help` and `-h` itself, a word without a command prints the help, and a Presenter that drops events is provided.
//  3. A parse error (unknown command, flag or missing argument) fails with `CliError.ShowHelp`;
//     `run` turns that into `invalid_input` (exit 2). The library does not call process.exit.
//  4. A flag can be optional and repeatable: `Flag.String("tag").pipe(Flag.atLeast(0))`.
// So the tree is built with effect/cli, not a hand-written parser.
import type { Effect } from "effect";
import { Command } from "effect/cli";
import { boardCommands } from "./commands/board.ts";
import { columnCommands } from "./commands/column.ts";
import { migrateCommands } from "./commands/migrate.ts";
import { reltypeCommands } from "./commands/reltype.ts";
import { tagCommands } from "./commands/tag.ts";
import { ticketClaimCommands } from "./commands/ticket-claim.ts";
import { ticketMdCommands } from "./commands/ticket-md.ts";
import { ticketReadCommands } from "./commands/ticket-read.ts";
import { ticketWriteCommands } from "./commands/ticket-write.ts";
import type { AnyCommand, Ctx } from "./context.ts";

/** A word that is only useful with a command after it prints `help` by itself. */
const group = (
  name: string,
  help: Effect.Effect<void>,
  commands: AnyCommand[],
): AnyCommand =>
  Command.make(name, {}, () => help).pipe(
    // biome-ignore lint/suspicious/noExplicitAny: commands of different input types in one list
    Command.withSubcommands(commands as any),
  ) as AnyCommand;

export const buildProgram = (ctx: Ctx, help: Effect.Effect<void>) =>
  group("kb", help, [
    group("board", help, boardCommands(ctx)),
    group("column", help, columnCommands(ctx)),
    group("reltype", help, reltypeCommands(ctx)),
    group("tag", help, tagCommands(ctx)),
    group("ticket", help, [
      ...ticketReadCommands(ctx),
      ...ticketWriteCommands(ctx),
      ...ticketClaimCommands(ctx),
      ...ticketMdCommands(ctx),
    ]),
    // `migrate` is a command, not a group.
    ...migrateCommands(ctx),
  ]);
