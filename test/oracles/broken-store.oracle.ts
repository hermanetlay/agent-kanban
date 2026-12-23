/**
 * This oracle owns one promise about a store that cannot be read: `kb` says that
 * the store is broken. It owns `schemaStatus` in `src/client/index.ts`,
 * `src/adapters/cli/version-command.ts`, and `isSqliteCorruptError` and
 * `mapSqlErrors` in `src/core/db.ts`.
 *
 * ```sh
 * kb board list   # → db_corrupt, exit 33
 * kb --version    # → db_corrupt, exit 33
 * ```
 *
 * Exit 1 means a mistake in `kb`. A person who sees it reports a bug, and an agent
 * tries again, while the file on this disk is what needs help.
 *
 * Broken store: for every command that finds the store broken when it reads it,
 * `kb --version` included, the command fails with `db_corrupt` and exit 33.
 * Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; RFC-0002
 * §6 and the error table.
 *
 * A history is a way to break the store file and one command. The driver makes a
 * real store with a board, a ticket and a claim, breaks the file, and runs the
 * real CLI. The model knows from the way it was broken whether the first page,
 * which every command reads, still makes sense.
 *
 * Limits: a command that never reads the broken part works. When only the pages
 * after the first are damaged, that is `kb --version`, because it reads one
 * number near the start of the file.
 */
import { Database } from "bun:sqlite";
import {
  closeSync,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { run } from "../../src/adapters/cli/index.ts";
import { seen, type Trace } from "./world.ts";

const COMMANDS = {
  version: ["--version"],
  "board list": ["board", "list"],
  "board create": ["board", "create", "Beta"],
  "board delete": ["board", "delete", "A1", "--yes"],
  "column list": ["column", "list"],
  "tag list": ["tag", "list"],
  "reltype list": ["reltype", "list"],
  "ticket list": ["ticket", "list"],
  "ticket get": ["ticket", "get", "A1-1"],
  "ticket create": ["ticket", "create", "--title", "x"],
  "ticket claim": ["ticket", "claim", "A1-1", "--as", "ann"],
  "ticket export": ["ticket", "export", "A1-1"],
  "ticket template": ["ticket", "template"],
} as const;
type Name = keyof typeof COMMANDS;
const NAMES = Object.keys(COMMANDS) as Name[];

const BREAKS = [
  "other text",
  "a wrong header",
  "zeros after the first page",
] as const;

interface History {
  readonly command: Name;
  readonly broken: (typeof BREAKS)[number];
  readonly tty: boolean;
}

const PAGE = 4096;

const breakFile = (file: string, broken: History["broken"]) => {
  const size = statSync(file).size;
  if (broken === "other text") {
    writeFileSync(file, "this is not a store\n".repeat(300));
    return;
  }
  const at = broken === "a wrong header" ? 0 : PAGE;
  const length = broken === "a wrong header" ? 16 : size - PAGE;
  const handle = openSync(file, "r+");
  writeSync(handle, Buffer.alloc(length, 0), 0, length, at);
  closeSync(handle);
};

const model = ({ command, broken, tty }: History) =>
  command === "version" && broken === "zeros after the first page"
    ? { exit: 0, code: null, status: { current: true, sqlite: SQLITE } }
    : { exit: 33, code: tty ? null : "db_corrupt", status: null };

/** The SQLite of this process. */
const SQLITE = (
  new Database(":memory:").query("select sqlite_version() as v").get() as {
    v: string;
  }
).v;

const driver = async (
  { command, broken, tty }: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const home = mkdtempSync(join(tmpdir(), "kb-broken-oracle-"));
  const kb = async (args: readonly string[], onTerminal = false) => {
    let stdout = "";
    let stderr = "";
    const exit = await run([...args], {
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
      tty: onTerminal,
      stdin: { read: () => null },
      env: { HOME: home, KB_HOME: home },
    });
    return { exit, stdout, stderr };
  };
  try {
    await kb(["board", "create", "Alpha"]);
    await kb(COMMANDS["ticket create"]);
    const file = join(home, "kb.sqlite");
    for (const beside of ["-wal", "-shm"])
      rmSync(`${file}${beside}`, { force: true });
    breakFile(file, broken);
    const { exit, stderr } = await kb(COMMANDS[command], tty);
    const status =
      command === "version" && exit === 0
        ? JSON.parse((await kb([...COMMANDS[command], "--json"])).stdout)
        : null;
    observe("answer", {
      exit,
      code: tty ? null : (/"code":"(\w+)"/.exec(stderr)?.[1] ?? null),
      // The version that still can be read is the right one.
      status: status && {
        current: status.schema.stored === status.schema.expected,
        sqlite: status.sqlite.version,
      },
    });
  } catch (error) {
    observe("crash", String(error));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
};

const LAW = "broken store";

oracleProperty({
  id: "broken-store",
  owns: [
    "src/client/index.ts#schemaStatus",
    "src/adapters/cli/version-command.ts",
    "src/core/db.ts#isSqliteCorruptError",
    "src/core/db.ts#mapSqlErrors",
  ],
  law: {
    statement:
      "For every command that finds the store broken when it reads it, `kb --version` included, the command fails with `db_corrupt` and exit 33.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. RFC-0002 §6.",
    limits:
      "A command that never reads the broken part works, such as --version when only the pages after the first are damaged.",
  },
  histories: {
    arbitrary: fc.record<History>({
      command: fc.constantFrom(...NAMES),
      broken: fc.constantFrom(...BREAKS),
      tty: fc.boolean(),
    }),
    runs: 20,
    fixedSeeds: [73],
    states: [...NAMES, ...BREAKS, "for people"],
    constructed: NAMES.flatMap((command) =>
      BREAKS.map((broken, i) => ({
        name: `${command}: ${broken}`,
        enters: [command, broken, ...(i === 1 ? ["for people"] : [])],
        build: (): History => ({ command, broken, tty: i === 1 }),
      })),
    ),
    bases: 1,
    fixed: [
      {
        name: "a list of boards",
        history: { command: "board list", broken: "other text", tty: false },
      },
    ],
  },
  model,
  reached: (h) => [h.command, h.broken, ...(h.tty ? ["for people"] : [])],
  driver,
  check: (_h, trace, owed) =>
    differs("crash", LAW, seen(trace, "crash"), undefined) ??
    differs("answer", LAW, seen(trace, "answer"), owed) ??
    pass,
  calibrations: [
    {
      name: "it looks like a mistake in kb",
      law: LAW,
      history: { fixed: "a list of boards" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer"
            ? { ...o, value: { exit: 1, code: null, status: null } }
            : o,
        ),
    },
  ],
});
