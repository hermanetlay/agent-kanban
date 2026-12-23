/**
 * This oracle owns one promise about a file that is not a store of this `kb`: it
 * stays as it is. It owns `src/core/schema-version.ts`, and `lookAtStore` and
 * `prepareStore` in `src/core/store.ts`.
 *
 * ```sh
 * KB_HOME=~/other-tool kb board list   # → not_a_store, exit 35
 * kb board list                        # an older store → schema_outdated, exit 30
 * kb board list                        # a newer store → schema_too_new, exit 31
 * ```
 *
 * `kb` opens `kb.sqlite` in one folder. Another tool can have a file there with
 * that name, and its version number can be the same as ours, because many
 * programs count from 1. So the number alone does not say whose file it is.
 *
 * Other files: for every store file that belongs to another program, or to an
 * older or newer `kb`, the command is refused and the file is not changed.
 * Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23, also for
 * the error `not_a_store`; PRD FR30a; RFC-0002 §6.
 *
 * A history is who made the file, the version number in it, its journal mode, one
 * command, and what the other program does meanwhile: nothing, writing, or making
 * the file after `kb` saw that there was none. The driver makes the file, runs the real CLI, and compares every
 * byte before and after. The model knows who made the file: the number only
 * matters for a store that `kb` made.
 *
 * Limits: `kb --version` works on an older or newer store, because it tells you
 * the two versions. A file of version 0 with nothing in it is a new store
 * (new-store.oracle.ts). That `kb` keeps its own store in WAL mode has a test, but no
 * law yet. Changes that another program left in its WAL file are
 * not covered: SQLite itself may move them into the main file.
 */
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer } from "effect";
import fc from "fast-check";
import { run } from "../../src/adapters/cli/index.ts";
import { KanbanClient } from "../../src/client/index.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { bundledMigrations } from "../../src/core/migrations.ts";
import { seen, type Trace } from "./world.ts";

/** What other programs have in their files. */
const OTHERS = {
  "a table": ["create table mine (x)", "insert into mine values (1)"],
  "only a view": ["create view mine as select 1 as x"],
  "tables named like ours": [
    "create table boards (x)",
    "create table effect_sql_migrations (x)",
  ],
  "nothing but a version": [],
} as const;
const MAKERS = ["kb", ...(Object.keys(OTHERS) as (keyof typeof OTHERS)[])];

const COMMANDS = {
  version: ["--version"],
  "board list": ["board", "list"],
  "board create": ["board", "create", "Beta"],
  "board delete": ["board", "delete", "A1", "--yes"],
  "ticket list": ["ticket", "list"],
  "ticket create": ["ticket", "create", "--title", "x"],
  "ticket claim": ["ticket", "claim", "A1-1", "--as", "ann"],
  "tag delete": ["tag", "delete", "red"],
} as const;
const NAMES = Object.keys(COMMANDS) as (keyof typeof COMMANDS)[];

/** The version of this `kb`. */
const OURS = 1;
const VERSIONS = [-1, 0, OURS, 2, 7] as const;

/** What the other program does while `kb` starts. */
const MOMENTS = [
  "it is done",
  "it is writing",
  // `kb` saw no file, and is about to make its own.
  "it makes the file just then",
] as const;

interface History {
  readonly maker: (typeof MAKERS)[number];
  readonly version: (typeof VERSIONS)[number];
  readonly journal: "DELETE" | "WAL";
  readonly command: (typeof NAMES)[number];
  readonly moment: (typeof MOMENTS)[number];
}

/** Null when the file is a store of this `kb`, or a new one. */
const model = ({ maker, version, command }: History) => {
  if (maker !== "kb")
    return maker === "nothing but a version" && version === 0
      ? null
      : { exit: 35, code: "not_a_store", namesFile: true };
  if (version === OURS) return null;
  // The versions are what `--version` is for.
  if (command === "version") return { exit: 0, code: null, namesFile: false };
  return version < OURS
    ? { exit: 30, code: "schema_outdated", namesFile: false }
    : { exit: 31, code: "schema_too_new", namesFile: false };
};

const driver = async (
  { maker, version, journal, command, moment }: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const home = mkdtempSync(join(tmpdir(), "kb-other-oracle-"));
  const file = join(home, "kb.sqlite");
  const kb = async (
    args: readonly string[],
    client?: Layer.Layer<KanbanClient>,
  ) => {
    let stderr = "";
    const exit = await run([...args], {
      stdout: () => {},
      stderr: (text) => {
        stderr += text;
      },
      tty: false,
      stdin: { read: () => null },
      env: { HOME: home, KB_HOME: home },
      ...(client ? { client } : {}),
    });
    return { exit, stderr };
  };
  const owed = model({ maker, version, journal, command, moment });
  const late = moment === "it makes the file just then";
  let before = null as Buffer | null;
  const makeFile = () => {
    const db = new Database(file, { create: true });
    // With `kb` in the file, its journal mode cannot change.
    if (!late) db.run(`PRAGMA journal_mode = ${journal}`);
    if (maker !== "kb")
      for (const sql of OTHERS[maker as keyof typeof OTHERS]) db.run(sql);
    else if (late)
      for (const sql of Object.values(bundledMigrations)) db.run(sql);
    db.run(`PRAGMA user_version = ${version}`);
    db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    db.close();
    before = existsSync(file) ? readFileSync(file) : null;
  };
  /** The real client, and the file is made between its two looks at the store. */
  const interrupted = () =>
    KanbanClient.local.pipe(
      Layer.provideMerge(
        CoreLiveWith({
          trace: (step) =>
            Effect.sync(() => {
              if (step === "create-store") makeFile();
            }),
        }).pipe(Layer.provide(BunServices.layer)),
      ),
    ) as Layer.Layer<KanbanClient>;
  let writer: Database | undefined;
  try {
    if (maker === "kb" && !late) {
      await kb(["board", "create", "Alpha"]);
      await kb(COMMANDS["ticket create"]);
    }
    if (!late) makeFile();
    // A store that `kb` may use would rightly wait for the writer.
    if (moment === "it is writing" && owed) {
      writer = new Database(file);
      writer.run("BEGIN IMMEDIATE");
    }
    const { exit, stderr } = await kb(
      COMMANDS[command],
      late ? interrupted() : undefined,
    );
    observe("answer", {
      exit,
      code: /"code":"(\w+)"/.exec(stderr)?.[1] ?? null,
      // The message, not only a field beside it: people read the message.
      namesFile: (
        /"message":("(?:[^"\\]|\\.)*")/.exec(stderr)?.[1] ?? ""
      ).includes(file),
    });
    observe("same file", before?.equals(readFileSync(file)) ?? false);
  } catch (error) {
    observe("crash", String(error));
  } finally {
    writer?.close();
    rmSync(home, { recursive: true, force: true });
  }
};

const LAW = "other files";

const reached = (h: History): string[] =>
  model(h) === null
    ? ["a store to use"]
    : [
        h.maker,
        `version ${h.version}`,
        h.journal,
        h.command,
        h.moment,
        ...(h.maker !== "kb" && h.version === OURS ? ["our number"] : []),
      ];

oracleProperty({
  id: "other-files",
  owns: [
    "src/core/schema-version.ts",
    "src/core/store.ts#lookAtStore",
    "src/core/store.ts#prepareStore",
    "src/core/errors.ts#NotAStore.message",
  ],
  law: {
    statement:
      "For every store file that belongs to another program, or to an older or newer `kb`, the command is refused and the file is not changed.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR30a; RFC-0002 §6.",
    limits:
      "--version works on an older or newer store. A file of version 0 with nothing in it is a new store. Changes left in the WAL file of another program are not covered.",
  },
  histories: {
    arbitrary: fc.record<History>({
      maker: fc.constantFrom(...MAKERS),
      version: fc.constantFrom(...VERSIONS),
      journal: fc.constantFrom<History["journal"][]>("DELETE", "WAL"),
      command: fc.constantFrom(...NAMES),
      moment: fc.constantFrom(...MOMENTS),
    }),
    runs: 30,
    fixedSeeds: [79],
    states: [
      ...MAKERS,
      ...VERSIONS.map((v) => `version ${v}`),
      ...NAMES,
      ...MOMENTS,
      "DELETE",
      "WAL",
      "our number",
      "a store to use",
    ],
    constructed: [
      ...MAKERS.flatMap((maker) =>
        MOMENTS.flatMap((moment) =>
          VERSIONS.map((version, i) => {
            const history: History = {
              maker,
              version,
              journal: i % 2 === 0 ? "DELETE" : "WAL",
              command: "board create",
              moment,
            };
            return {
              name: `${maker}, version ${version}, ${moment}`,
              enters: reached(history),
              build: (): History => history,
            };
          }),
        ),
      ),
      ...NAMES.flatMap((command) =>
        (["a table", "kb"] as const).map((maker) => {
          const history: History = {
            maker,
            version: maker === "kb" ? 2 : OURS,
            journal: "DELETE",
            command,
            moment: "it is done",
          };
          return {
            name: `${command}, made by ${maker}`,
            enters: reached(history),
            build: (): History => history,
          };
        }),
      ),
    ],
    bases: 1,
    fixed: [
      {
        name: "a newer store",
        history: {
          maker: "kb",
          version: 2,
          journal: "DELETE",
          command: "board list",
          moment: "it is done",
        },
      },
    ],
  },
  model,
  reached,
  driver,
  check: (_h, trace, owed) =>
    differs("crash", LAW, seen(trace, "crash"), undefined) ??
    (owed === null
      ? undefined
      : (differs("answer", LAW, seen(trace, "answer"), owed) ??
        differs("same file", LAW, seen(trace, "same file"), true))) ??
    pass,
  calibrations: [
    {
      name: "the file was switched to WAL",
      law: LAW,
      history: { fixed: "a newer store" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "same file" ? { ...o, value: false } : o,
        ),
    },
    {
      name: "the command was not refused",
      law: LAW,
      history: { fixed: "a newer store" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer"
            ? { ...o, value: { exit: 0, code: null, namesFile: false } }
            : o,
        ),
    },
  ],
});
