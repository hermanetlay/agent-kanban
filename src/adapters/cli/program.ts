// The command tree (plan §4.2) on effect/cli.
// Spike result (2026-12-20), the four questions of plan Phase 2:
//  1. The parser runs on an argv array: `Command.runWith(root, {version, renderErrors:false})(argv)`.
//  2. Help output goes through `CliOutput.Presenter`; we never print library output: `run` handles
//     `--help`, `-h` and no arguments itself, and a Presenter that drops events is provided.
//  3. A parse error (unknown command, flag or missing argument) fails with `CliError.ShowHelp`;
//     `run` turns that into `invalid_input` (exit 2). The library does not call process.exit.
//  4. A flag can be optional and repeatable: `Flag.String("tag").pipe(Flag.atLeast(0))`.
// So the tree is built with effect/cli, not a hand-written parser.
import { Effect } from "effect";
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
import type { Ctx } from "./context.ts";

// biome-ignore lint/suspicious/noExplicitAny: commands of different input types in one list
type AnyCommand = Command.Command<string, any, any, any, any>;

const group = (name: string, commands: AnyCommand[]): AnyCommand[] =>
  commands.length === 0
    ? []
    : [
        Command.make(name, {}, () => Effect.void).pipe(
          // biome-ignore lint/suspicious/noExplicitAny: non-empty list built above
          Command.withSubcommands(commands as any),
        ) as AnyCommand,
      ];

export const buildProgram = (ctx: Ctx) => {
  const groups: AnyCommand[] = [
    ...group("board", boardCommands(ctx)),
    ...group("column", columnCommands(ctx)),
    ...group("reltype", reltypeCommands(ctx)),
    ...group("tag", tagCommands(ctx)),
    ...group("ticket", [
      ...ticketReadCommands(ctx),
      ...ticketWriteCommands(ctx),
      ...ticketClaimCommands(ctx),
      ...ticketMdCommands(ctx),
    ]),
    // `migrate` is a command, not a group: lane A adds it to the top level.
    ...migrateCommands(ctx),
  ];
  const root = Command.make("kb", {}, () => Effect.void);
  return groups.length === 0
    ? root
    : // biome-ignore lint/suspicious/noExplicitAny: non-empty list built above
      root.pipe(Command.withSubcommands(groups as any));
};
