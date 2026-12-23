/**
 * This oracle owns one promise about the command line: what you type is what
 * happens. It owns `index.ts`, `input.ts`, `program.ts`, `globals.ts`, `confirm.ts`
 * and `version-command.ts` in `src/adapters/cli`, and the files with commands in
 * `src/adapters/cli/commands`.
 *
 * ```sh
 * kb ticket create --title x --after OB1-1    # → createTicket({ title: "x", after: "OB1-1" })
 * kb ticket create --title x --body --version # → refused: --body has no value
 * kb ticket list --claimed --unclaimed        # → refused: they contradict each other
 * kb ticket create --help                     # → the help, and no ticket
 * kb mcp --board OB1                          # → refused: the server takes KB_BOARD
 * kb board delete OB1 --board AB1 --yes       # → refused: two boards, and one would be ignored
 * ```
 *
 * Agents write these commands and trust the exit code. A flag that is dropped
 * without an error looks like success, and the agent goes on with a ticket that
 * is not there or is in the wrong place.
 *
 * Command flags: for every `kb` command, each flag and value you give takes
 * effect, or the command is refused. Authority: Decision by Hermanet Lay (GitHub
 * hermanetlay), 2026-12-23; PRD FR25; RFC-0005 §2 to §5.
 *
 * A history is a command with its values, some flags, and sometimes one word
 * too many. The oracle writes the arguments from it, and works out from a table
 * which call to the client those flags ask for. The driver runs the real CLI
 * with a client that writes down each call and gives a fixed answer, or
 * refuses. It compares the calls, the exit code, what is printed, the warnings
 * and errors, and the files. What each call then does to the board belongs to
 * the other oracles.
 *
 * Limits: `kb mcp` alone starts the server, which `test/adapters/cli/mcp-words.test.ts`
 * covers. `KB_BOARD` and `KB_AGENT` are defaults, not flags: a command without a
 * use for them ignores them. A refused flag must be named, unless something else
 * is wrong too. A value that starts with a dash and stands apart
 * from its flag may be refused or used. Text for people must have the ID and
 * values it is about; its other words are free.
 */
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer } from "effect";
import fc from "fast-check";
import pkg from "../../package.json" with { type: "json" };
import { run } from "../../src/adapters/cli/index.ts";
import { KanbanClient } from "../../src/client/index.ts";
import { TicketNotFound } from "../../src/core/errors.ts";
import { pick, seen, type Trace } from "./world.ts";

// ---------------------------------------------------------------------------
// The commands
// ---------------------------------------------------------------------------

/** What a flag takes: one value, a value each time it is given, or nothing. */
type Takes = "one" | "many" | "nothing";

type Given = Readonly<Record<string, readonly string[]>>;
type Input = Readonly<Record<string, unknown>>;
type Calls = readonly (readonly [
  operation: string,
  input: Input | undefined,
])[];

interface Command {
  readonly args: readonly string[];
  /** The words given for `args`, where the usual ones do not fit. */
  readonly words?: readonly string[];
  readonly flags: Readonly<Record<string, Takes>>;
  /** The calls that the flags ask for, or null when they cannot all be followed. */
  readonly calls: (
    args: readonly string[],
    given: Given,
    env: Env,
  ) => Calls | null;
}

interface Env {
  readonly board: string | null;
  readonly agent: string | null;
}

const FILE_TEXT = "text of the file";
const STDIN_TEXT = "text of stdin";
const TICKET = {
  id: "OB1-7",
  title: "Seventh",
  column: "todo",
  rev: 3,
  links: [],
  tags: [],
  body: "",
  claim: null,
};
/** A client that says no. */
const NOT_FOUND = { code: "ticket_not_found", exit: 11 };
/** An error that nobody planned has no code (RFC-0004 §5). */
const BROKEN = { exit: 1 };
/** With this, people can tell a bug in `kb` from a refusal. */
const BUG = "unexpected error";
const MARKDOWN = "---\ntitle: x\n---\n";

/** `{ to: value }` for a flag that is given, else nothing. */
const one = (given: Given, flag: string, to = flag): Input =>
  given[flag] ? { [to]: given[flag][0] } : {};
const many = (given: Given, flag: string, to: string): Input =>
  given[flag] ? { [to]: given[flag] } : {};
const on = (given: Given, flag: string, to = flag): Input =>
  given[flag] ? { [to]: true } : {};
const any = (given: Given, ...flags: string[]) => flags.some((f) => given[f]);

const boardOf = (given: Given, env: Env): Input => {
  // An empty KB_BOARD names no board; an empty --board is a wrong one.
  const board = given.board?.[0] ?? (env.board || null);
  return board === null ? {} : { board };
};

/** The text that `--from` names. Null when there is no such file. */
const textOf = (given: Given): string | null =>
  ({ "-": STDIN_TEXT, "a file": FILE_TEXT })[given.from?.[0] ?? ""] ?? null;

const linksOf = (given: Given): Input | null => {
  const links = (given.link ?? []).map((text) => /^([^:]*):(.*)$/s.exec(text));
  if (links.some((l) => l === null)) return null;
  return links.length
    ? { links: links.map((l) => ({ type: l?.[1], to: l?.[2] })) }
    : {};
};

const list =
  (stale: Input) =>
  (_args: readonly string[], given: Given, env: Env): Calls | null => {
    if (given.claimed && given.unclaimed) return null;
    if (given.all && given.limit) return null;
    const limit = given.limit?.[0];
    const input = {
      ...boardOf(given, env),
      ...one(given, "column"),
      ...many(given, "tag", "tags"),
      ...on(given, "claimed"),
      ...(given.unclaimed ? { claimed: false } : {}),
      ...on(given, "stale"),
      ...stale,
      ...on(given, "archived"),
      ...many(given, "has-link", "has_link"),
      ...many(given, "no-link", "no_link"),
      ...one(given, "cursor"),
      // Text that is no number goes on as it is, and the core refuses it.
      ...(limit === undefined
        ? {}
        : { limit: /^\d+$/.test(limit) ? Number(limit) : limit }),
    };
    const next = { ...input, cursor: NEXT };
    return [
      ["listTickets", input],
      ...(given.all ? [["listTickets", next] as const] : []),
    ];
  };

/** The fake client has one more page after every first page. */
const NEXT = "next-page";
const row = (id: string) => ({ ...TICKET, id, holder: null });
const FIRST_PAGE = [row("OB1-7")];
const SECOND_PAGE = Array.from({ length: 23 }, (_, i) => row(`OB1-${i + 60}`));

const LIST_FLAGS = {
  board: "one",
  column: "one",
  tag: "many",
  claimed: "nothing",
  unclaimed: "nothing",
  stale: "nothing",
  archived: "nothing",
  "has-link": "many",
  "no-link": "many",
  limit: "one",
  cursor: "one",
  all: "nothing",
} as const;

const onTicket = (operation: string): Command => ({
  args: ["id"],
  flags: {},
  calls: ([id]) => [[operation, { id }]],
});

const byHolder = (operation: string, flags: Command["flags"]): Command => ({
  args: ["id"],
  flags: { as: "one", ...flags },
  calls: ([id], given, env) => {
    const holder = given.as?.[0] ?? env.agent;
    return holder ? [[operation, { id, holder, ...on(given, "force") }]] : null;
  },
});

const link = (operation: string): Command => ({
  args: ["from", "type", "to"],
  flags: {},
  calls: ([from, type, to]) => [[operation, { from, type, to }]],
});

const COMMANDS: Readonly<Record<string, Command>> = {
  list: { args: [], flags: LIST_FLAGS, calls: list({}) },
  stale: { args: [], flags: LIST_FLAGS, calls: list({ stale: true }) },
  get: onTicket("getTicket"),
  create: {
    args: [],
    flags: {
      board: "one",
      title: "one",
      body: "one",
      column: "one",
      tag: "many",
      link: "many",
      before: "one",
      after: "one",
      from: "one",
    },
    calls: (_args, given, env) => {
      const place = {
        ...one(given, "before"),
        ...one(given, "after"),
        ...boardOf(given, env),
      };
      if (given.from) {
        const text = textOf(given);
        if (text === null) return null;
        if (any(given, "title", "body", "column", "tag", "link")) return null;
        return [["createFromMarkdown", { text, ...place }]];
      }
      const links = linksOf(given);
      return (
        links && [
          [
            "createTicket",
            {
              // The core refuses an empty title.
              title: given.title?.[0] ?? "",
              ...one(given, "body"),
              ...one(given, "column"),
              ...many(given, "tag", "tags"),
              ...links,
              ...place,
            },
          ],
        ]
      );
    },
  },
  update: {
    args: ["id"],
    flags: {
      title: "one",
      body: "one",
      "tag-add": "many",
      "tag-remove": "many",
      from: "one",
      force: "nothing",
    },
    calls: ([id], given) => {
      if (given.from) {
        const text = textOf(given);
        if (text === null) return null;
        if (any(given, "title", "body", "tag-add", "tag-remove")) return null;
        return [["updateFromMarkdown", { id, text, ...on(given, "force") }]];
      }
      if (given.force) return null;
      return [
        [
          "updateTicket",
          {
            id,
            ...one(given, "title"),
            ...one(given, "body"),
            ...many(given, "tag-add", "tags_add"),
            ...many(given, "tag-remove", "tags_remove"),
          },
        ],
      ];
    },
  },
  move: {
    args: ["id"],
    flags: { column: "one", before: "one", after: "one" },
    calls: ([id], given) => [
      [
        "moveTicket",
        {
          id,
          ...one(given, "column"),
          ...one(given, "before"),
          ...one(given, "after"),
        },
      ],
    ],
  },
  claim: byHolder("claimTicket", {}),
  release: byHolder("releaseTicket", { force: "nothing" }),
  history: onTicket("getClaimHistory"),
  link: link("linkTickets"),
  unlink: link("unlinkTickets"),
  archive: onTicket("archiveTicket"),
  // `model` adds the question that a terminal asks without `--yes` (FR10).
  purge: {
    args: ["id"],
    flags: { yes: "nothing" },
    calls: ([id]) => [["purgeTicket", { id }]],
  },
  export: {
    args: ["id"],
    flags: { to: "one", force: "nothing" },
    calls: ([id], given) =>
      clashesWithFile(given) ? null : [["exportTicket", { id }]],
  },
  template: {
    args: [],
    flags: { board: "one", to: "one", force: "nothing" },
    calls: (_args, given, env) =>
      clashesWithFile(given) ? null : [["ticketTemplate", boardOf(given, env)]],
  },
};

/** A number is passed on as one; other text goes on as it is, and the core refuses it. */
const number = (given: Given, flag: string): Input => {
  const text = given[flag]?.[0];
  if (text === undefined) return {};
  return { [flag]: /^\d+$/.test(text) ? Number(text) : text };
};

/** `true` or `false`. Null when the flag says anything else. */
const autoRelease = (given: Given): Input | null => {
  const text = given["auto-release"]?.[0];
  if (text === undefined) return {};
  return text === "true" || text === "false"
    ? { auto_release: text === "true" }
    : null;
};

/** A command on a whole board: its input, and the board that is named. */
const onBoard = (
  operation: string,
  args: readonly string[],
  flags: Command["flags"],
  input: (args: readonly string[], given: Given) => Input | null,
): Command => ({
  args,
  flags: { board: "one", ...flags },
  calls: (words, given, env) => {
    const asked = input(words, given);
    return asked && [[operation, { ...asked, ...boardOf(given, env) }]];
  },
});

/** The commands outside `kb ticket`. Those above are `kb ticket` commands. */
const OTHERS: Readonly<Record<string, Command>> = {
  "board create": {
    args: ["name"],
    flags: {},
    calls: ([name]) => [["createBoard", { name }]],
  },
  "board list": {
    args: [],
    flags: {},
    calls: () => [["listBoards", undefined]],
  },
  "board rename": {
    args: ["board", "name"],
    flags: {},
    calls: ([board, name]) => [["renameBoard", { board, name }]],
  },
  "board delete": {
    args: ["board"],
    words: ["ob1"],
    flags: { yes: "nothing" },
    calls: ([board]) => [["deleteBoard", { board }]],
  },
  "board set-stale-threshold": {
    args: ["board", "minutes"],
    words: ["OB1", "25"],
    flags: {},
    calls: ([board]) => [["setStaleThreshold", { board, minutes: 25 }]],
  },
  "board release-claims": {
    args: [],
    flags: { board: "one", as: "one" },
    calls: (_args, given, env) => {
      const holder = given.as?.[0] ?? env.agent;
      // `KB_BOARD` is not enough for this one (release-claims.oracle.ts).
      return holder
        ? [["releaseBoardClaims", { holder, ...one(given, "board") }]]
        : null;
    },
  },
  "column list": onBoard("listColumns", [], {}, () => ({})),
  "column add": onBoard(
    "addColumn",
    ["name"],
    { position: "one", "auto-release": "one" },
    ([name], given) => {
      const released = autoRelease(given);
      return released && { name, ...number(given, "position"), ...released };
    },
  ),
  "column rename": onBoard(
    "renameColumn",
    ["column", "name"],
    {},
    ([column, name]) => ({ column, name }),
  ),
  "column remove": onBoard(
    "removeColumn",
    ["column"],
    { "move-to": "one" },
    ([column], given) => ({ column, ...one(given, "move-to", "move_to") }),
  ),
  "column reorder": onBoard(
    "reorderColumn",
    ["column"],
    { before: "one", after: "one", position: "one" },
    ([column], given) => ({
      column,
      ...one(given, "before"),
      ...one(given, "after"),
      ...number(given, "position"),
    }),
  ),
  "column set-flags": onBoard(
    "setColumnFlags",
    ["column"],
    { "auto-release": "one" },
    ([column], given) => {
      const released = autoRelease(given);
      return released && { column, ...released };
    },
  ),
  "reltype list": onBoard("listRelTypes", [], {}, () => ({})),
  "reltype add": onBoard(
    "addRelType",
    ["id", "inverse"],
    { name: "one" },
    ([id, inverse], given) => ({
      id,
      inverse,
      name: id,
      ...one(given, "name"),
    }),
  ),
  "reltype remove": onBoard("removeRelType", ["id"], {}, ([id]) => ({ id })),
  "tag list": onBoard("listTags", [], {}, () => ({})),
  "tag delete": onBoard(
    "deleteTag",
    ["tag"],
    { "replace-with": "one" },
    ([tag], given) => ({ tag, ...one(given, "replace-with", "replace_with") }),
  ),
};

/** `kb migrate` is reserved: it says so, and never calls the client. */
const RESERVED: Readonly<Record<string, Command>> = {
  migrate: { args: [], flags: {}, calls: () => [] },
};

/** These ask first, on a terminal and without `--yes` (FR10). */
const ASKS = ["purge", "board delete"];

/** `--force` is about the file of `--to`, and `--json` is about what is printed. */
const clashesWithFile = (given: Given) =>
  given.to ? given.json !== undefined : given.force !== undefined;

const ALL: Readonly<Record<string, Command>> = {
  ...COMMANDS,
  ...OTHERS,
  ...RESERVED,
};
const NAMES = Object.keys(ALL);
/** These print markdown, unless `--json` is given. */
const MARKDOWN_COMMANDS = ["export", "template"];

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

const VALUES = [
  "x",
  "two words",
  "",
  "a=b",
  "blocks:OB1-1",
  "a:b:c",
  "25",
  "-",
  "-h",
  "--help",
  "--version",
  "--json",
  "--wizard",
  "- item",
  "true",
  "false",
] as const;

const EXTRAS = [
  "--help",
  "-h",
  "--version",
  "--bogus",
  "--wizard",
  "--completions=zsh",
  "--log-level=debug",
  "one-word-more",
] as const;

interface FlagChoice {
  /** Picks a flag of the command; `--json` is one of them. */
  readonly flag: number;
  readonly value: number;
  /** `--flag=value` instead of `--flag value`. */
  readonly joined: boolean;
}

interface History {
  readonly command: number;
  readonly flags: readonly FlagChoice[];
  readonly extra: (typeof EXTRAS)[number] | null;
  readonly env: Env;
  readonly tty: boolean;
  /** The client refuses its first call, or breaks; or the board vanishes between two calls. */
  readonly fails: "refuses" | "breaks" | "vanishes" | null;
  /** What the person types when `purge` asks. */
  readonly reply: (typeof REPLIES)[number];
  /** Only these words, with no command: `kb`, or `kb ticket`. */
  readonly bare: (typeof BARE)[number] | null;
  /** `kb mcp` with these words after it, and nothing else. */
  readonly server: readonly (typeof SERVER_WORDS)[number][] | null;
}

const BARE = ["kb", "ticket", "board", "column", "reltype", "tag"] as const;
const SERVER_WORDS = [
  "--board=AB1",
  "--board AB1",
  "--as=ann",
  "--json",
  "--not-a-flag",
  "one-word-more",
  "--help",
  "-h",
  "--version",
] as const;
const REPLIES = ["y\n", "YES\r\n", "n\n", "\n", "yesterday\n", null] as const;

interface Plan {
  readonly argv: readonly string[];
  readonly env: Env;
  readonly tty: boolean;
  readonly fails: History["fails"];
  readonly reply: History["reply"];
  readonly bare: History["bare"];
  readonly server: History["server"];
  readonly name: string;
  readonly args: readonly string[];
  readonly given: Given;
  readonly extra: History["extra"];
  /** A value starts with a dash and stands apart from its flag. */
  readonly dashed: boolean;
  /** A flag that takes one value is given twice. */
  readonly twice: boolean;
}

const ARGS = ["OB1-1", "blocks", "OB1-2"];
/** Every command knows `--json`; the others are refused where they have no use. */
const NOT_ALWAYS_USED = { board: "one", as: "one" } as const;
const PATHS = ["a file", "-", "no such file"];
const NEW_PATHS = ["a new file", "a file"];

const resolve = (history: History): Plan => {
  const h: History =
    history.server === null
      ? history
      : { ...history, flags: [], extra: null, bare: null };
  const name = pick(NAMES, h.command);
  const { args: names, words = ARGS, flags } = ALL[name] as Command;
  const args = words.slice(0, names.length);
  const known = {
    json: "nothing",
    ...flags,
    ...NOT_ALWAYS_USED,
  } as Record<string, Takes>;
  const argv =
    h.server !== null
      ? ["mcp", ...h.server.flatMap((word) => word.split(" "))]
      : h.bare === null
        ? [...(name in COMMANDS ? ["ticket", name] : name.split(" ")), ...args]
        : h.bare === "kb"
          ? []
          : [h.bare];
  const given: Record<string, string[]> = {};
  let dashed = false;
  let twice = false;
  for (const { flag: n, value: v, joined } of h.bare === null ? h.flags : []) {
    const flag = pick(Object.keys(known), n);
    const takes = known[flag] as Takes;
    if (takes === "nothing") {
      if (given[flag]) continue;
      given[flag] = [];
      argv.push(`--${flag}`);
      continue;
    }
    const value =
      flag === "from"
        ? pick(PATHS, v)
        : flag === "to"
          ? pick(NEW_PATHS, v)
          : pick(VALUES, v);
    if (takes === "one" && given[flag]) twice = true;
    given[flag] = [...(given[flag] ?? []), value];
    if (joined) argv.push(`--${flag}=${value}`);
    else argv.push(`--${flag}`, value);
    if (!joined && /^-./.test(value)) dashed = true;
  }
  if (h.extra !== null) argv.push(h.extra);
  return {
    argv,
    env: h.env,
    tty: h.tty,
    fails: h.fails,
    reply: h.reply,
    bare: h.bare,
    server: h.server,
    name,
    args,
    given,
    extra: h.extra,
    dashed,
    twice,
  };
};

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

interface Result {
  readonly exit: number;
  /** The kind of output, and what it says. */
  readonly result: string;
  readonly printed: unknown;
  /** Each warning and the error, in order. */
  readonly stderr: readonly unknown[];
  readonly calls: Calls;
  readonly files: Readonly<Record<string, string>>;
}

const FILES = { "a file": FILE_TEXT };

const refusal = (
  { exit, ...fields }: { exit: number; code?: string; command?: string },
  json: boolean,
  calls: Calls = [],
): Result => ({
  exit,
  result: "nothing",
  printed: null,
  stderr: [
    ...calls.map(() => LOGGED),
    json ? fields : exit === BROKEN.exit ? BUG : "a sentence",
  ],
  calls,
  files: FILES,
});

const INVALID = { code: "invalid_input", exit: 2 };

const agrees = (reply: History["reply"]) => /^y(es)?\s*$/i.test(reply ?? "");

/** What the call gave, as the JSON of the command, and the words that text must have. */
const printedBy = (
  { name, args, given, reply, fails }: Plan,
  json: boolean,
): readonly [value: unknown, words: readonly string[]] => {
  switch (name) {
    case "list":
    case "stale":
      if (given.all)
        return [
          [...FIRST_PAGE, ...SECOND_PAGE],
          [...FIRST_PAGE, ...SECOND_PAGE].map((t) => t.id),
        ];
      return [
        { board: "OB1", tickets: FIRST_PAGE, next_cursor: NEXT },
        ["OB1-7", NEXT, String(SECOND_PAGE.length)],
      ];
    case "history":
      return [HISTORY, ["ann", "claim"]];
    case "claim":
    case "release":
      return [RECORD, [RECORD.ticket_id, RECORD.holder]];
    case "link":
      return [LINK, Object.values(LINK)];
    case "unlink":
      return [null, args];
    case "purge":
      // The question shows the ticket first.
      return [
        TICKET.id,
        given.yes || json
          ? [TICKET.id]
          : [
              TICKET.id,
              TICKET.title,
              "Delete? [y/N]",
              ...(agrees(reply) ? [] : ["Cancelled"]),
            ],
      ];
    case "board create":
      return [BOARD_MADE, ["OB1"]];
    case "board list":
      return [BOARDS, BOARDS.flatMap((b) => [b.id, b.name])];
    case "board rename":
      return [BOARD_RENAMED, ["OB1", "Oracle Board"]];
    case "board delete":
      return [
        BOARD_GONE,
        given.yes || json
          ? ["OB1"]
          : [
              "OB1",
              ...(fails === "vanishes" ? [] : ["Oracle Board"]),
              "Delete? [y/N]",
              ...(agrees(reply) ? [] : ["Cancelled"]),
            ],
      ];
    case "board set-stale-threshold":
      return [THRESHOLD, ["OB1", "25"]];
    case "board release-claims":
      return [[RECORD], [RECORD.ticket_id, RECORD.holder]];
    case "column list":
    case "column reorder":
      return [
        [{ ...COLUMN, auto_release: true }],
        name === "column list"
          ? [COLUMN.id, COLUMN.name, "auto-release"]
          : [args[0] as string],
      ];
    case "column add":
    case "column set-flags":
      return [{ ...COLUMN, auto_release: true }, [COLUMN.id]];
    case "column rename":
      return [COLUMN_RENAMED, [COLUMN.id, COLUMN.name]];
    case "column remove":
      return [COLUMN_GONE, [COLUMN.id]];
    case "reltype list":
      return [[RELTYPE], [RELTYPE.id, RELTYPE.inverse]];
    case "reltype add":
      return [RELTYPE, [RELTYPE.id]];
    case "reltype remove":
      return [{ id: RELTYPE.id }, [RELTYPE.id]];
    case "tag list":
      return [[TAG], [TAG.name, String(TAG.tickets)]];
    case "tag delete":
      // Which tickets were changed, or else that the tag is gone.
      return given["replace-with"]
        ? [[TICKET], [TICKET.id]]
        : [[], [args[0] as string]];
    case "migrate":
      return [null, ["kb migrate is not available"]];
    case "export":
    case "template":
      return [{ text: MARKDOWN }, []];
    case "get":
      return [TICKET, [TICKET.id, TICKET.title, TICKET.column]];
    default:
      return [TICKET, [TICKET.id]];
  }
};

/** The flags that this command has no use for. */
const uselessOf = ({ name, given }: Plan): readonly string[] =>
  Object.keys(given).filter(
    (f) => f !== "json" && !(f in (ALL[name] as Command).flags),
  );

/** The results that fit, best first. */
const model = (plan: Plan): readonly Result[] => {
  const { name, args, given, env, extra, argv } = plan;
  const json = given.json !== undefined || !plan.tty;
  const refused = refusal(INVALID, json);
  // Where `--json` may be a value, either form of the error will do.
  const maybe =
    plan.dashed || plan.twice
      ? [refused, ...(argv.includes("--json") ? [refusal(INVALID, true)] : [])]
      : [];
  const shown = (result: string): Result => ({
    exit: 0,
    result,
    printed:
      result !== "version"
        ? null
        : argv.includes("--json") || !plan.tty
          ? STATUS
          : STATUS_WORDS,
    // Only the version asks the store something.
    stderr: result === "version" ? [LOGGED] : [],
    calls: [],
    files: FILES,
  });
  if (plan.server !== null) {
    const has = (...words: string[]) => words.some((w) => argv.includes(w));
    if (has("--help", "-h")) return [shown("help")];
    if (has("--version")) return [shown("version")];
    return [refusal(INVALID, has("--json") || !plan.tty)];
  }
  if (extra === "--help" || extra === "-h") return [shown("help"), ...maybe];
  if (extra === "--version") return [shown("version"), ...maybe];
  if (extra !== null) return [refused, ...maybe];
  if (plan.bare !== null) return [shown("help")];
  const { calls } = ALL[name] as Command;
  const useless = uselessOf(plan).length > 0;
  const asked = plan.twice || useless ? null : calls(args, given, env);
  if (asked === null) return [refused, ...maybe];
  if (name in RESERVED) {
    const fields = { code: "not_available", exit: 9, command: name };
    const [, printed] = printedBy(plan, json);
    return [{ ...refusal(fields, json), result: "text", printed }];
  }
  return [works(plan, asked, json), ...maybe];
};

/** What `board delete` reads to show it; its words are owned by board-delete.oracle.ts. */
const whatTheBoardHas = (board: string): Calls => [
  ...[{}, { archived: true }].flatMap((which) => {
    const input = { board, limit: 200, ...which };
    return [
      ["listTickets", input],
      ["listTickets", { ...input, cursor: NEXT }],
    ] as const;
  }),
  ["listBoards", undefined],
];

/** A command that calls the client. */
const works = (plan: Plan, asked: Calls, json: boolean): Result => {
  const { name, args, given } = plan;
  let calls = asked;
  // On a terminal, a list also counts how many more tickets there are.
  if (calls[0]?.[0] === "listTickets" && !json && !given.all)
    calls = [
      ...calls,
      ["listTickets", { ...calls[0][1], cursor: NEXT, limit: 200 }],
    ];
  let agreed = true;
  if (ASKS.includes(name) && !given.yes) {
    // The question would end up inside the JSON.
    if (json)
      return refusal(
        {
          code: "confirmation_required",
          exit: 5,
          command: `kb ${name === "purge" ? "ticket purge" : name} ${args[0]} --yes`,
        },
        json,
      );
    agreed = agrees(plan.reply);
    calls = [
      ...(name === "purge"
        ? ([["getTicket", { id: args[0] }]] as const)
        : whatTheBoardHas(args[0] as string)),
      ...(agreed ? calls : []),
    ];
  }
  if (plan.fails === "refuses" || plan.fails === "breaks")
    return refusal(
      plan.fails === "refuses" ? NOT_FOUND : BROKEN,
      json,
      calls.slice(0, 1),
    );
  const to = given.to?.[0];
  if (to !== undefined && to in FILES && !given.force)
    return refusal({ code: "file_exists", exit: 8 }, json, calls);
  const [value, words] = printedBy(plan, json);
  const markdown = MARKDOWN_COMMANDS.includes(name) && !given.json;
  const base = {
    exit: 0,
    stderr: [
      ...calls.map(() => LOGGED),
      ...(given.from ? [json ? { warning: IGNORED } : IGNORED] : []),
    ],
    calls,
    files: to === undefined ? FILES : { ...FILES, [to]: MARKDOWN },
  };
  if (to !== undefined) return { ...base, result: "nothing", printed: null };
  if (markdown) return { ...base, result: "markdown", printed: null };
  return json
    ? { ...base, result: "json", printed: value }
    : { ...base, result: "text", printed: words };
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

/** A warning of the core, and one about the file of `--from`. */
const LOGGED = "a warning of the core";
const IGNORED = "a key of the file is ignored";

const HISTORY = [
  { at: "2026-01-01", action: "claim", holder: "ann", performed_by: "ann" },
];
const BOARD_MADE = { board_id: "OB1", created: "2026-01-01" };
const OTHER_BOARD = { id: "AB1", name: "Another Board" };
const BOARDS = [OTHER_BOARD, { id: "OB1", name: "Oracle Board" }];
const BOARD_RENAMED = { board_id: "OB1", name: "Oracle Board" };
const BOARD_GONE = { board_id: "OB1" };
const THRESHOLD = { board: "OB1", stale_threshold_minutes: 25 };
/** The store keeps a number for a flag; the answer says true or false. */
const COLUMN = { id: "ready", name: "Ready", position: 4, auto_release: 1 };
const COLUMN_RENAMED = { id: "ready", name: "Ready" };
const COLUMN_GONE = { column: "ready" };
const RELTYPE = { id: "mirrors", name: "Mirror", inverse: "mirrored-by" };
const TAG = { name: "red", tickets: 31 };
const RECORD = { ticket_id: "OB1-7", holder: "ann" };
const LINK = { from: "OB1-7", type: "relates-to", to: "OB1-8" };

/** One line of stderr. A sentence for people is not compared. */
const lineOf = (line: string): unknown => {
  if (line.startsWith(`${BUG}: `)) return BUG;
  for (const warning of [LOGGED, IGNORED])
    if (line === warning || line === `warning: ${warning}`) return warning;
  try {
    const { message, id, path, ...fields } = JSON.parse(line);
    return fields;
  } catch {
    return "a sentence";
  }
};

const kindOf = (stdout: string): string => {
  if (stdout === "") return "nothing";
  if (stdout === MARKDOWN) return "markdown";
  if (stdout.startsWith("kb: ")) return "help";
  if (/^kb \d|^\{"kb":/.test(stdout)) return "version";
  try {
    JSON.parse(stdout);
    return "json";
  } catch {
    return "text";
  }
};

/** What `--version` prints (RFC-0005 §7). */
const STATUS = {
  kb: pkg.version,
  contract: 1,
  schema: { expected: 12, stored: 11 },
  sqlite: { version: "9.8.7", pinned: true },
};
const STATUS_WORDS = [
  `kb ${pkg.version}`,
  "contract 1",
  "expected 12",
  "stored 11",
  "9.8.7 pinned",
];

const ANSWERS: Readonly<Record<string, (input: Input) => unknown>> = {
  listTickets: ({ cursor }) =>
    cursor === NEXT
      ? { board: "OB1", tickets: SECOND_PAGE }
      : { board: "OB1", tickets: FIRST_PAGE, next_cursor: NEXT },
  getClaimHistory: () => HISTORY,
  claimTicket: () => RECORD,
  releaseTicket: () => RECORD,
  linkTickets: () => LINK,
  unlinkTickets: () => null,
  purgeTicket: () => TICKET.id,
  exportTicket: () => MARKDOWN,
  ticketTemplate: () => MARKDOWN,
  createFromMarkdown: () => ({ ticket: TICKET, warnings: [IGNORED] }),
  updateFromMarkdown: () => ({ ticket: TICKET, warnings: [IGNORED] }),
  createBoard: () => BOARD_MADE,
  listBoards: () => BOARDS,
  renameBoard: () => BOARD_RENAMED,
  deleteBoard: () => BOARD_GONE,
  setStaleThreshold: () => THRESHOLD,
  releaseBoardClaims: () => [RECORD],
  listColumns: () => [COLUMN],
  addColumn: () => COLUMN,
  renameColumn: () => COLUMN_RENAMED,
  removeColumn: () => COLUMN_GONE,
  reorderColumn: () => [COLUMN],
  setColumnFlags: () => COLUMN,
  listRelTypes: () => [RELTYPE],
  addRelType: () => RELTYPE,
  removeRelType: () => ({ id: RELTYPE.id }),
  listTags: () => [TAG],
  deleteTag: ({ replace_with }) => (replace_with === undefined ? [] : [TICKET]),
  schemaStatus: ({ sqlite }) => ({
    stored: STATUS.schema.stored,
    expected: STATUS.schema.expected,
    state: "outdated",
    ...(sqlite ? { sqlite: STATUS.sqlite } : {}),
  }),
};

const MAIN = join(import.meta.dirname, "../../src/main.ts");

const driver = async (
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "kb-cli-oracle-"));
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    writeFileSync("a file", FILE_TEXT);
    const calls: [string, unknown][] = [];
    const client = new Proxy({} as KanbanClient["Service"], {
      get: (_, operation: string) => (input: Input) =>
        Effect.gen(function* () {
          const answer = (ANSWERS[operation] ?? (() => TICKET))(input);
          if (operation !== "schemaStatus") calls.push([operation, input]);
          yield* Effect.logInfo("a note that nobody asked for");
          yield* Effect.logWarning("a warning", "of the core");
          // How --version fails is owned by broken-store.oracle.ts.
          if (operation === "schemaStatus") return answer;
          if (plan.fails === "breaks") throw new Error("a bug in the core");
          if (plan.fails === "refuses")
            return yield* Effect.fail(new TicketNotFound({ id: "OB1-1" }));
          return plan.fails === "vanishes" &&
            plan.name === "board delete" &&
            operation === "listBoards"
            ? [OTHER_BOARD]
            : answer;
        }),
    });
    let stdout = "";
    let stderr = "";
    // Text can come in pieces.
    const stdin = ASKS.includes(plan.name)
      ? [plan.reply]
      : ["text of", " stdin", null];
    const { board, agent } = plan.env;
    const exit = await run([...plan.argv], {
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
      tty: plan.tty,
      stdin: {
        // Bytes, as the real program gives them.
        read: () => {
          const text = stdin.shift() ?? null;
          return text === null ? null : new TextEncoder().encode(text);
        },
      },
      env: {
        HOME: dir,
        ...(board === null ? {} : { KB_BOARD: board }),
        ...(agent === null ? {} : { KB_AGENT: agent }),
      },
      client: Layer.succeed(KanbanClient, client),
    });
    if (plan.server !== null && !plan.tty) {
      // Only the whole program can start the server. It ends when stdin does.
      const home = mkdtempSync(join(tmpdir(), "kb-cli-oracle-mcp-"));
      const child = Bun.spawnSync(["bun", MAIN, ...plan.argv], {
        cwd: home,
        env: { PATH: process.env.PATH, HOME: home, KB_HOME: home },
        stdin: new Uint8Array(),
        timeout: 20_000,
      });
      rmSync(home, { recursive: true, force: true });
      observe("program", {
        exit: child.exitCode,
        result: kindOf(child.stdout.toString()),
        stderr: child.stderr
          .toString()
          .split("\n") // This machine may lack the pinned SQLite; that says nothing about the words.
          .filter((line) => line && !line.includes("KB_SQLITE_LIB"))
          .map(lineOf),
      });
    }
    observe("the refused flag", {
      named: uselessOf(plan).some((f) => stderr.includes(`--${f}`)),
      nonsense: /undefined|null/.test(stderr),
    });
    const kind = kindOf(stdout);
    const [, words] = printedBy(plan, false);
    observe("result", {
      exit,
      result: kind,
      printed:
        kind === "json" || (kind === "version" && stdout.startsWith("{"))
          ? JSON.parse(stdout)
          : kind === "version"
            ? STATUS_WORDS.filter((word) => stdout.includes(word))
            : kind === "text"
              ? // These two count also when they are wrong.
                [...new Set([...words, "Cancelled", OTHER_BOARD.name])].filter(
                  (word) => stdout.includes(word),
                )
              : null,
      stderr: stderr.split("\n").filter(Boolean).map(lineOf),
      calls,
      files: Object.fromEntries(
        readdirSync(".").map((file) => [file, readFileSync(file, "utf8")]),
      ),
    });
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
};

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "command flags";

const NO_ENV: Env = { board: null, agent: "me" };

/** A history from the words a person would type. */
const typed = (
  name: string,
  flags: readonly (readonly [
    flag: string,
    value?: string | undefined,
    joined?: boolean,
  ])[],
  choice: Partial<History> = {},
): History => {
  const known = [
    ...new Set([
      "json",
      ...Object.keys((ALL[name] as Command).flags),
      ...Object.keys(NOT_ALWAYS_USED),
    ]),
  ];
  return {
    command: NAMES.indexOf(name),
    flags: flags.map(([flag, value, joined = false]) => ({
      flag: known.indexOf(flag),
      value:
        value === undefined
          ? 0
          : Math.max(
              (VALUES as readonly string[]).indexOf(value),
              PATHS.indexOf(value),
              NEW_PATHS.indexOf(value),
            ),
      joined,
    })),
    extra: null,
    env: NO_ENV,
    tty: false,
    fails: null,
    reply: null,
    bare: null,
    server: null,
    ...choice,
  };
};

const reached = (plan: Plan): string[] => {
  const [first] = model(plan);
  const { given, extra } = plan;
  if (plan.bare !== null) return [`only ${plan.bare}`];
  if (plan.server !== null) return plan.server.map((word) => `kb mcp ${word}`);
  return [
    first?.exit && first.result === "nothing"
      ? `${plan.name}, refused`
      : plan.name,
    ...(first?.exit === NOT_FOUND.exit ? ["the client refuses"] : []),
    ...(first?.exit === BROKEN.exit ? ["the client breaks"] : []),
    ...(ASKS.includes(plan.name) && first?.exit === 0 && !given.yes
      ? [`${plan.name}, ${agrees(plan.reply) ? "agreed" : "not agreed"}`]
      : []),
    ...(first?.exit === INVALID.exit &&
    Object.keys(given).some(
      (f) => f in NOT_ALWAYS_USED && !(f in (ALL[plan.name] as Command).flags),
    )
      ? ["a flag without a use"]
      : []),
    ...(given.to?.[0] === "a file" ? ["a file that is there"] : []),
    ...(plan.dashed ? ["a value with a dash"] : []),
    ...(plan.twice ? ["a flag given twice"] : []),
    ...(extra ? [extra] : []),
    ...(given.from && any(given, "before", "after")
      ? ["placed from a file"]
      : []),
    ...(given.claimed && given.unclaimed ? ["claimed and unclaimed"] : []),
    ...(given.all && given.limit ? ["all with a limit"] : []),
  ];
};

/** A history that is named for what it types, and enters what it reaches. */
const trying = (name: string, history: History) => ({
  name,
  enters: reached(resolve(history)),
  build: () => history,
});

/** Every flag by itself, with every kind of value, and next to `--from`. */
const EVERY_FLAG = NAMES.flatMap((name) =>
  Object.entries<Takes>({
    ...(ALL[name] as Command).flags,
    ...NOT_ALWAYS_USED,
  }).flatMap(([flag, takes]) => {
    const yes = ASKS.includes(name) && flag !== "yes" ? [["yes"] as const] : [];
    const values =
      takes === "nothing"
        ? [undefined]
        : flag === "from"
          ? PATHS
          : flag === "to"
            ? NEW_PATHS
            : flag in NOT_ALWAYS_USED && !(flag in (ALL[name] as Command).flags)
              ? ["x", ""]
              : flag === "auto-release"
                ? ["true", "false", "x", ""]
                : ["x", "", "blocks:OB1-1", "a:b:c", "25"];
    const from = "from" in (ALL[name] as Command).flags && flag !== "from";
    return [
      ...values.map((value, i) =>
        trying(
          `${name} --${flag}${value === undefined ? "" : `=${value}`}`,
          typed(name, [...yes, [flag, value, true]], { tty: i % 2 === 0 }),
        ),
      ),
      ...(from
        ? [
            trying(
              `${name} --from with --${flag}`,
              typed(name, [
                ["from", "a file"],
                [flag, takes === "nothing" ? undefined : "x"],
              ]),
            ),
          ]
        : []),
    ];
  }),
);

oracleProperty({
  id: "cli-command-flags",
  owns: [
    "src/adapters/cli/index.ts",
    "src/adapters/cli/input.ts",
    "src/adapters/cli/program.ts",
    "src/adapters/cli/confirm.ts",
    "src/adapters/cli/version-command.ts",
    "src/adapters/cli/globals.ts",
    "src/adapters/cli/commands/board.ts",
    "src/adapters/cli/commands/column.ts",
    "src/adapters/cli/commands/migrate.ts",
    "src/adapters/cli/commands/reltype.ts",
    "src/adapters/cli/commands/tag.ts",
    "src/adapters/cli/commands/ticket-claim.ts",
    "src/adapters/cli/commands/ticket-md.ts",
    "src/adapters/cli/commands/ticket-read.ts",
    "src/adapters/cli/commands/ticket-write.ts",
  ],
  law: {
    statement:
      "For every `kb` command, each flag and value you give takes effect, or the command is refused.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR25; RFC-0005 §2 to §5.",
    limits:
      "kb mcp alone starts the server and is not run here. KB_BOARD and KB_AGENT are defaults, not flags, and may be ignored. A value that starts with a dash and stands apart from its flag may be refused or used. Text for people is only checked for the values it is about.",
  },
  histories: {
    arbitrary: fc.record<History>({
      command: fc.nat({ max: NAMES.length - 1 }),
      flags: fc.array(
        fc.record<FlagChoice>({
          flag: fc.nat({ max: 13 }),
          value: fc.nat({ max: VALUES.length - 1 }),
          joined: fc.boolean(),
        }),
        { maxLength: 7 },
      ),
      extra: fc.option(fc.constantFrom(...EXTRAS), { freq: 3 }),
      env: fc.record<Env>({
        board: fc.constantFrom(null, "", "AB1"),
        agent: fc.constantFrom(null, "", "me"),
      }),
      tty: fc.boolean(),
      fails: fc.option(fc.constantFrom("refuses", "breaks", "vanishes"), {
        freq: 9,
      }),
      reply: fc.constantFrom(...REPLIES),
      bare: fc.option(fc.constantFrom(...BARE), { freq: 19 }),
      server: fc.option(
        fc.array(fc.constantFrom(...SERVER_WORDS), {
          minLength: 1,
          maxLength: 3,
        }),
        { freq: 49 },
      ),
    }),
    runs: 300,
    fixedSeeds: [41],
    states: [
      ...NAMES,
      ...NAMES.map((name) => `${name}, refused`),
      "a value with a dash",
      "a flag given twice",
      "placed from a file",
      "claimed and unclaimed",
      "all with a limit",
      "the client refuses",
      "the client breaks",
      ...ASKS.flatMap((name) => [`${name}, agreed`, `${name}, not agreed`]),
      "a flag without a use",
      "a file that is there",
      ...BARE.map((word) => `only ${word}`),
      ...SERVER_WORDS.map((word) => `kb mcp ${word}`),
      ...EXTRAS,
    ],
    constructed: [
      ...EVERY_FLAG,
      ...NAMES.flatMap((name) =>
        [false, true].flatMap((tty) => {
          const flags = ASKS.includes(name) ? [["yes"] as const] : [];
          return [
            trying(
              `${name}, ${tty ? "on a terminal" : "piped"}`,
              typed(name, flags, { tty }),
            ),
            trying(
              `${name}, refused by the client, ${tty ? "on a terminal" : "piped"}`,
              typed(name, flags, { tty, fails: "refuses" }),
            ),
            trying(
              `${name}, and the client breaks, ${tty ? "on a terminal" : "piped"}`,
              typed(name, flags, { tty, fails: "breaks" }),
            ),
          ];
        }),
      ),
      ...ASKS.flatMap((name) =>
        REPLIES.map((reply) =>
          trying(
            `${name}, answered with ${JSON.stringify(reply)}`,
            typed(name, [], { tty: true, reply }),
          ),
        ),
      ),
      ...["export", "template"].map((name) =>
        trying(
          `${name} over a file, with --force`,
          typed(name, [["to", "a file"], ["force"]]),
        ),
      ),
      trying(
        "refused on a terminal, with --json",
        typed("get", [["json"]], { tty: true, extra: "one-word-more" }),
      ),
      ...["create", "update"].map((name) =>
        trying(
          `${name} from a file on a terminal, with --json`,
          typed(name, [["from", "a file"], ["json"]], { tty: true }),
        ),
      ),
      trying(
        "every ticket after a cursor",
        typed("list", [["all"], ["cursor", "x"]]),
      ),
      trying(
        "from a file on another board",
        typed("create", [["from", "a file"]], {
          env: { board: "AB1", agent: null },
          tty: true,
        }),
      ),
      ...SERVER_WORDS.flatMap((word) =>
        [false, true].map((tty) =>
          trying(
            `kb mcp ${word}, ${tty ? "on a terminal" : "piped"}`,
            typed("list", [], { server: [word], tty }),
          ),
        ),
      ),
      ...BARE.map((bare) =>
        trying(`only ${bare}`, typed("list", [], { bare })),
      ),
      ...["list", "create", "template"].map((name) =>
        trying(
          `${name} with an empty KB_BOARD`,
          typed(name, [], { env: { board: "", agent: null } }),
        ),
      ),
      ...ASKS.map((name) =>
        trying(
          `${name} on a terminal, with --json`,
          typed(name, [["json"]], { tty: true, reply: "y\n" }),
        ),
      ),
      trying(
        "board delete, and the board vanishes before the question",
        typed("board delete", [], {
          tty: true,
          reply: "y\n",
          fails: "vanishes",
        }),
      ),
      ...NAMES.map((name) => ({
        name: `${name}, as JSON`,
        enters: [name],
        build: (): History =>
          typed(name, ASKS.includes(name) ? [["yes"], ["json"]] : [["json"]]),
      })),
      ...(["--help", "-h", "--version"] as const).map((value) => ({
        name: `${value} as the value of --body`,
        enters: ["a value with a dash"],
        build: (): History =>
          typed("create", [
            ["title", "x"],
            ["body", value],
          ]),
      })),
      ...(["--help", "--version", "- item"] as const).map((value) => ({
        name: `--title=${value}`,
        enters: ["create"],
        build: (): History => typed("create", [["title", value, true]]),
      })),
      ...EXTRAS.map((extra) => ({
        name: `${extra} after a command that works`,
        enters: [extra],
        build: (): History => typed("create", [["title", "x"]], { extra }),
      })),
      {
        name: "a flag given twice",
        enters: ["a flag given twice", "create, refused"],
        build: (): History =>
          typed("create", [
            ["title", "x"],
            ["title", "two words"],
          ]),
      },
      {
        name: "a link without a type",
        enters: ["create, refused"],
        build: (): History =>
          typed("create", [
            ["title", "x"],
            ["link", "x"],
          ]),
      },
      {
        name: "a claim by nobody",
        enters: ["claim, refused"],
        build: (): History =>
          typed("claim", [], { env: { board: null, agent: null } }),
      },
      {
        name: "a purge without --yes",
        enters: ["purge, refused"],
        build: (): History => typed("purge", []),
      },
      {
        name: "from a file, below a ticket",
        enters: ["placed from a file", "create"],
        build: (): History =>
          typed("create", [
            ["from", "a file"],
            ["after", "x"],
          ]),
      },
      {
        name: "from stdin, above a ticket",
        enters: ["placed from a file", "create"],
        build: (): History =>
          typed("create", [
            ["from", "-"],
            ["before", "x"],
          ]),
      },
      {
        name: "list --claimed --unclaimed",
        enters: ["claimed and unclaimed", "list, refused"],
        build: (): History => typed("list", [["claimed"], ["unclaimed"]]),
      },
      {
        name: "list --all --limit 25",
        enters: ["all with a limit", "list, refused"],
        build: (): History => typed("list", [["all"], ["limit", "25"]]),
      },
      ...NAMES.map((name) => ({
        name: `${name} with a word too many`,
        enters: [`${name}, refused`],
        build: (): History => typed(name, [], { extra: "one-word-more" }),
      })),
      ...["update", "export", "template"].map((name) => ({
        name: `${name} --force without a file`,
        enters: [`${name}, refused`],
        build: (): History => typed(name, [["force"]]),
      })),
      {
        name: "export to a file, with --json",
        enters: ["export, refused"],
        build: (): History => typed("export", [["to"], ["json"]]),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "a ticket with a body",
        history: typed("create", [
          ["title", "x"],
          ["body", "two words"],
        ]),
      },
      {
        name: "a flag without a use",
        history: typed("board delete", [["yes"], ["board", "x", true]]),
      },
    ],
  },
  resolve,
  model,
  reached,
  driver,
  check: (plan, trace, fits) => {
    if (plan.server !== null && !plan.tty) {
      const { exit, result, stderr } = fits[0] as Result;
      const wrong = differs("program", LAW, seen(trace, "program"), {
        exit,
        result,
        // The warning is from the client of this test, not from the real one.
        stderr: stderr.filter((line) => line !== LOGGED),
      });
      if (wrong) return wrong;
    }
    // A person who reads "bad arguments" still has to find out which one.
    const words = differs(
      "the refused flag",
      LAW,
      seen(trace, "the refused flag"),
      {
        named: uselessOf(plan).length > 0,
        nonsense: false,
      },
    );
    if (words && !(plan.dashed || plan.twice || plan.extra !== null))
      return words;
    const got = seen(trace, "result");
    const same = fits.find(
      (fit) => differs("result", LAW, got, fit) === undefined,
    );
    return (same ? undefined : differs("result", LAW, got, fits[0])) ?? pass;
  },
  calibrations: [
    {
      name: "the body is dropped",
      law: LAW,
      history: { fixed: "a ticket with a body" },
      corrupt: (trace: Trace) =>
        trace.map((o) => ({
          ...o,
          value: {
            ...(o.value as Result),
            calls: [["createTicket", { title: "x" }]],
          },
        })),
    },
    {
      name: "the refused flag is not named",
      law: LAW,
      history: { fixed: "a flag without a use" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "the refused flag"
            ? { ...o, value: { named: false, nonsense: false } }
            : o,
        ),
    },
    {
      name: "the help is shown instead",
      law: LAW,
      history: { fixed: "a ticket with a body" },
      corrupt: (trace: Trace) =>
        trace.map((o) => ({
          ...o,
          value: {
            ...(o.value as Result),
            result: "help",
            printed: null,
            stderr: [],
            calls: [],
          },
        })),
    },
  ],
});
