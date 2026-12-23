/**
 * This oracle owns one promise about the config file: a new board gets what the
 * file says. It owns `src/core/config.ts`, and `create` in `src/core/boards.ts`.
 *
 * ```yaml
 * # ~/.config/kb/config.yaml
 * columns:
 *   - name: C# work          # → a column named `C# work`
 *   - name: Won't do # later # → a column named `Won't do`
 *     auto_release: true     # → moving a ticket here releases its claim
 * stale_threshold_minutes: 45
 * ```
 *
 * People write this file by hand and see its effect only when they create a
 * board. A name that is cut short, or a comment that ends up in a name, becomes
 * a column ID that agents then use in every call.
 *
 * Config file: for every config file, a new board gets exactly the columns,
 * flags and stale threshold written in it, or the create is refused and names
 * the line. Authority: Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-23; PRD FR5 and FR5a; OQ-16.
 *
 * A history starts from what the writer means: a list of columns, a threshold,
 * and at most one mistake. The oracle writes the file from that, with the
 * quotes, comments, indents and line endings that people use, so it never reads
 * YAML to know the answer. The driver creates a board with the real services and
 * lists its columns. A mistake must be refused with its own line number, and
 * leave no board behind. The file is in each of the folders it can be in, and a
 * different file is in the others.
 *
 * Limits: a file has at most one mistake. The YAML that the file may use is a
 * list of columns with plain or quoted values; other YAML, such as `[a, b]`, is
 * a mistake. A message has to name the file and the line; its other words are
 * free. With no columns in the file, a board gets the default ones.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import fc from "fast-check";
import { vi } from "vitest";
import { Boards } from "../../src/core/boards.ts";
import { emptyWorld, pick, type Refusal, seen, type Trace } from "./world.ts";

// ---------------------------------------------------------------------------
// Histories: what the writer means
// ---------------------------------------------------------------------------

/** Column names, the ID each gives, and whether YAML needs quotes around it. */
const NAMES = [
  ["To do", "to-do", false],
  ["Won't do", "won-t-do", false],
  ["C# work", "c-work", false],
  ["Bugs#2", "bugs-2", false],
  ["R&D", "r-d", false],
  ["Done!", "done", false],
  ["2024", "2024", false],
  ['Say "hi"', "say-hi", false],
  ["-ish", "ish", false],
  ["Review: code", "review-code", true],
  ["# hash", "hash", true],
  ["it's # here", "it-s-here", true],
  ["[draft]", "draft", true],
  ["*", "", true],
] as const;
/** The last name gives no ID, so only a mistake uses it. */
const USABLE = NAMES.length - 1;

const COMMENTS = ["", " # first", " # don't touch", ' # "', " #"] as const;

interface Item {
  /** Which name. */
  readonly name: number;
  readonly quote: "none" | "single" | "double";
  readonly comment: number;
  readonly flag: boolean | null;
  /** The flag comes before the name. */
  readonly flagFirst: boolean;
  /** The dash stands on a line of its own. */
  readonly alone: boolean;
  /** The column has a key that kb does not know. */
  readonly extra: boolean;
}

const COLUMN_MISTAKES = {
  "an unclosed quote": ["- name: 'Zebra"],
  "text after a quote": ["- name: 'a' and 'b'"],
  "a colon without quotes": ["- name: Zebra: two"],
  "a list as a name": ["- name: [Zebra]"],
  "a column that is only text": ["- Zebra"],
  "no space after the dash": ["-name: Zebra"],
  "a column without a name": ["- auto_release: true"],
  "an empty name": ["- name:"],
  "a name without letters": ["- name: '***'"],
  "a flag that is not true or false": ["- name: Zebra", "  auto_release: yes"],
  "a name twice in one column": ["- name: Zebra", "  name: Yak"],
  "a property with too little indent": ["- name: Zebra", " auto_release: true"],
  "a property with too much indent": [
    "- name: Zebra",
    "    auto_release: true",
  ],
  "a tab": ["- name: Zebra", "\tauto_release: true"],
  "a tab after the spaces": ["- name: Zebra", "  \tauto_release: true"],
  "a dash with too much indent": ["- name: Zebra", "  - name: Yak"],
  "a column that is there twice": ["- name: Zebra", "- name: ZEBRA"],
  "two columns with one ID": ["- name: Zebra two", "- name: Zebra-Two"],
} as const;

const TOP_MISTAKES = {
  "a threshold of zero": ["stale_threshold_minutes: 0"],
  "a threshold that is not a number": ["stale_threshold_minutes: soon"],
  "a threshold with a fraction": ["stale_threshold_minutes: 1.5"],
  "a threshold that is too large": [
    "stale_threshold_minutes: 9007199254740993",
  ],
  "a line without a key": ["just text"],
  "an indented key at the top": ["stale_threshold_minutes: 5", "  color: red"],
  "columns as text": ["columns: Zebra"],
  "columns in brackets": ["columns: [Zebra]"],
  "a threshold twice": [
    "stale_threshold_minutes: 5",
    "stale_threshold_minutes: 5",
  ],
  "columns twice": ["columns: []", "columns: []"],
} as const;

type ColumnMistake = keyof typeof COLUMN_MISTAKES;
type TopMistake = keyof typeof TOP_MISTAKES;
type Mistake = ColumnMistake | TopMistake;
const MISTAKES = [
  ...Object.keys(COLUMN_MISTAKES),
  ...Object.keys(TOP_MISTAKES),
] as Mistake[];

const UNKNOWN = {
  none: [],
  text: ["color: red # why not"],
  "nested keys": ["theme:", "  dark: true", "  - x"],
  "a list": ["labels:", "- bug", "", "- chore"],
} as const;

/** Where the file is: under `XDG_CONFIG_HOME`, or else in `.config` of the home folder. */
const PLACES = [
  "XDG_CONFIG_HOME",
  "HOME, XDG_CONFIG_HOME empty",
  "HOME, XDG_CONFIG_HOME not set",
  "the user's home folder, HOME empty",
] as const;

interface History {
  readonly place: (typeof PLACES)[number];
  /** There is a folder where the file should be. */
  readonly unreadable: boolean;
  /** Null leaves the key out; an empty list is written as `[]`. */
  readonly columns: readonly Item[] | null;
  readonly threshold: number | null;
  readonly thresholdFirst: boolean;
  readonly unknown: keyof typeof UNKNOWN;
  readonly indent: 0 | 2 | 4;
  readonly spread: boolean;
  readonly windows: boolean;
  readonly bom: boolean;
  readonly mistake: { readonly kind: Mistake; readonly at: number } | null;
}

// ---------------------------------------------------------------------------
// The file that says it
// ---------------------------------------------------------------------------

const quoted = ({ name, quote }: Item): string => {
  const [text, , needed] = pick(NAMES, name);
  if (quote === "double") return JSON.stringify(text);
  return quote === "single" || needed
    ? `'${text.replaceAll("'", "''")}'`
    : text;
};

const itemLines = (item: Item): string[] => {
  const comment = pick(COMMENTS, item.comment);
  const name = `name: ${quoted(item)}${comment}`;
  const flag = item.flag === null ? [] : [`auto_release: ${item.flag}`];
  const lines = [
    ...(item.flagFirst ? [...flag, name] : [name, ...flag]),
    ...(item.extra ? ["color: blue"] : []),
  ];
  return item.alone
    ? [`-${comment}`, ...lines.map((l) => `  ${l}`)]
    : lines.map((l, i) => `${i === 0 ? "- " : "  "}${l}`);
};

/** The text of the file, and the line of its mistake. */
const write = (h: History): { text: string; mistake: number | null } => {
  const { mistake } = h;
  const inColumns =
    mistake !== null && mistake.kind in COLUMN_MISTAKES
      ? COLUMN_MISTAKES[mistake.kind as ColumnMistake]
      : null;
  const atTop =
    mistake !== null && inColumns === null
      ? TOP_MISTAKES[mistake.kind as TopMistake]
      : null;
  // A mistake is always on the last of its own lines.
  const lines: { text: string; bad?: boolean }[] = [];
  const add = (texts: readonly string[], bad: boolean) => {
    for (const [i, text] of texts.entries()) {
      if (h.spread) lines.push({ text: i % 2 ? "" : "  # a note" });
      lines.push({ text, bad: bad && i === texts.length - 1 });
    }
  };
  const threshold =
    h.threshold === null || atTop?.[0]?.startsWith("stale")
      ? []
      : [`stale_threshold_minutes: ${h.threshold} # minutes`];
  if (h.thresholdFirst) add(threshold, false);
  add(UNKNOWN[h.unknown], false);
  const items = [...(h.columns ?? [])].map(itemLines);
  if (!atTop?.[0]?.startsWith("columns")) {
    if (h.columns !== null || inColumns !== null)
      add(
        [items.length || inColumns ? "columns: # mine" : "columns: []"],
        false,
      );
    const indent = (texts: readonly string[]) =>
      texts.map((t) => (t.startsWith("\t") ? t : " ".repeat(h.indent) + t));
    const at = (mistake?.at ?? 0) % (items.length + 1);
    for (let i = 0; i <= items.length; i++) {
      if (inColumns && i === at) add(indent(inColumns), true);
      add(indent(items[i] ?? []), false);
    }
  }
  if (!h.thresholdFirst) add(threshold, false);
  if (atTop) add(atTop, true);
  if (h.spread) lines.push({ text: "" }, { text: "# the end" });
  const bad = lines.findIndex((l) => l.bad);
  return {
    text:
      (h.bom ? "\ufeff" : "") +
      lines.map((l) => l.text).join(h.windows ? "\r\n" : "\n"),
    mistake: bad < 0 ? null : bad + 1,
  };
};

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

type Column = readonly [id: string, name: string, autoRelease: boolean];

const DEFAULTS: readonly Column[] = [
  ["backlog", "Backlog", false],
  ["todo", "Todo", false],
  ["in-progress", "In Progress", false],
  ["review", "Review", false],
  ["done", "Done", true],
];

const model = (h: History) => {
  if (h.unreadable)
    return {
      answer: { refused: "invalid_input", line: null, says: true },
      boards: 0,
      warnings: 0,
    };
  const { mistake } = write(h);
  if (mistake !== null)
    return {
      answer: { refused: "invalid_input", line: mistake, says: true },
      boards: 0,
      warnings: null,
    };
  const columns = (h.columns ?? []).map(({ name, flag }): Column => {
    const [text, id] = pick(NAMES, name);
    return [id, text, flag === true];
  });
  return {
    answer: {
      columns: columns.length ? columns : DEFAULTS,
      threshold: h.threshold ?? 30,
    },
    boards: 1,
    warnings:
      (h.unknown === "none" ? 0 : 1) +
      (h.columns ?? []).filter((c) => c.extra).length,
  };
};

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

const root = mkdtempSync(join(tmpdir(), "kb-config-oracle-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

// The user's own home folder is never read.
const user = vi.hoisted(() => ({ home: "" }));
vi.mock("node:os", async (original) => ({
  ...(await original<typeof import("node:os")>()),
  homedir: () => user.home,
}));
user.home = join(root, "user");

const FOLDERS = {
  xdg: join(root, "xdg", "kb"),
  home: join(root, "home", ".config", "kb"),
  user: join(root, "user", ".config", "kb"),
} as const;

/** Puts the file in its place, and another file in each place that must not be read. */
const place = (h: History): string => {
  const at =
    h.place === "XDG_CONFIG_HOME"
      ? "xdg"
      : h.place.startsWith("HOME")
        ? "home"
        : "user";
  for (const folder of Object.values(FOLDERS)) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "config.yaml"), "columns:\n  - name: Wrong\n");
  }
  const file = join(FOLDERS[at], "config.yaml");
  rmSync(file);
  if (h.unreadable) mkdirSync(file);
  else writeFileSync(file, write(h).text);
  if (at === "xdg") process.env.XDG_CONFIG_HOME = join(root, "xdg");
  else if (h.place.endsWith("not set")) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = "";
  process.env.HOME = at === "user" ? "" : join(root, "home");
  return file;
};

const driver = (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const { HOME, XDG_CONFIG_HOME } = process.env;
  const file = place(history);
  const stderr = process.stderr.write;
  let warnings = 0;
  process.stderr.write = (() => {
    warnings++;
    return true;
  }) as typeof process.stderr.write;
  return emptyWorld(
    Effect.gen(function* () {
      const boards = yield* Boards;
      const sql = yield* SqlClient.SqlClient;
      const made = yield* Effect.match(boards.create({ name: "New Board" }), {
        onSuccess: ({ board_id }) => ({ board_id }),
        onFailure: (e) => {
          const { code, message } = e as Refusal & { message: string };
          // Bun gives every error a hidden `line` of its own; users see only these.
          const { line, path } = { ...(e as object) } as {
            line?: number;
            path?: string;
          };
          return {
            refused: code ?? e._tag,
            line: line ?? null,
            // The message is all that a person sees.
            says:
              path === file &&
              message.includes(file) &&
              message.includes(line === undefined ? "EISDIR" : `line ${line}:`),
          };
        },
      });
      const rows = yield* sql.unsafe<{ minutes: number }>(
        "select stale_threshold_minutes as minutes from boards",
      );
      observe("boards", rows.length);
      if ("refused" in made) return observe("answer", made);
      const columns = yield* boards.listColumns({ board: made.board_id });
      observe("answer", {
        columns: columns.map((c) => [c.id, c.name, c.auto_release === 1]),
        threshold: rows[0]?.minutes,
      });
    }),
  )
    .catch((error: unknown) => {
      observe("crash", String(error));
    })
    .finally(() => {
      process.stderr.write = stderr;
      if (HOME === undefined) delete process.env.HOME;
      else process.env.HOME = HOME;
      if (XDG_CONFIG_HOME === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = XDG_CONFIG_HOME;
      observe("warnings", warnings);
    });
};

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "config file";

const PLAIN: History = {
  place: "XDG_CONFIG_HOME",
  unreadable: false,
  columns: null,
  threshold: null,
  thresholdFirst: false,
  unknown: "none",
  indent: 2,
  spread: false,
  windows: false,
  bom: false,
  mistake: null,
};

const item = (name: number, choice: Partial<Item> = {}): Item => ({
  name,
  quote: "none",
  comment: 0,
  flag: null,
  flagFirst: false,
  alone: false,
  extra: false,
  ...choice,
});

const ALL_NAMES = Array.from({ length: USABLE }, (_, i) => i);

const itemArb = fc.record<Item>({
  name: fc.nat({ max: USABLE - 1 }),
  quote: fc.constantFrom<Item["quote"][]>("none", "none", "single", "double"),
  comment: fc.nat({ max: COMMENTS.length - 1 }),
  flag: fc.option(fc.boolean()),
  flagFirst: fc.boolean(),
  alone: fc.boolean(),
  extra: fc.constantFrom(true, false, false, false, false),
});

const reached = (h: History): string[] => {
  if (h.unreadable) return ["a folder instead of a file"];
  if (h.mistake) return [h.mistake.kind];
  const items = h.columns ?? [];
  return [
    ...(items.length ? ["columns"] : ["default columns"]),
    ...(items.some((i) => i.comment % COMMENTS.length) ? ["a comment"] : []),
    ...(h.unknown === "none" ? [] : ["an unknown key"]),
    ...(items.some((i) => i.extra) ? ["an unknown key in a column"] : []),
    h.place,
    ...(h.threshold === null ? [] : ["a threshold"]),
  ];
};

oracleProperty({
  id: "config-file",
  owns: ["src/core/config.ts", "src/core/boards.ts#create"],
  law: {
    statement:
      "For every config file, a new board gets exactly the columns, flags and stale threshold written in it, or the create is refused and names the line.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR5, FR5a; OQ-16.",
    limits:
      "A file has at most one mistake. YAML other than a list of columns with plain or quoted values is a mistake. With no columns in the file, a board gets the default ones.",
  },
  histories: {
    arbitrary: fc.record<History>({
      place: fc.constantFrom(...PLACES),
      unreadable: fc.constantFrom(true, ...Array<boolean>(19).fill(false)),
      columns: fc.option(
        fc.uniqueArray(itemArb, {
          maxLength: USABLE,
          selector: (i) => i.name,
        }),
        { freq: 5 },
      ),
      threshold: fc.option(
        fc.oneof(
          fc.integer({ min: 1, max: 90 }),
          fc.constant(Number.MAX_SAFE_INTEGER),
        ),
      ),
      thresholdFirst: fc.boolean(),
      unknown: fc.constantFrom(
        ...(Object.keys(UNKNOWN) as (keyof typeof UNKNOWN)[]),
      ),
      indent: fc.constantFrom(0, 2, 4),
      spread: fc.boolean(),
      windows: fc.boolean(),
      bom: fc.boolean(),
      mistake: fc.option(
        fc.record({
          kind: fc.constantFrom(...MISTAKES),
          at: fc.nat({ max: 5 }),
        }),
      ),
    }),
    runs: 200,
    fixedSeeds: [17],
    states: [
      "columns",
      "default columns",
      "a comment",
      "an unknown key",
      "a threshold",
      "an unknown key in a column",
      "a folder instead of a file",
      ...PLACES,
      ...MISTAKES,
    ],
    constructed: [
      ...(["none", "single", "double"] as const).map((quote) => ({
        name: `every name, with quotes: ${quote}`,
        enters: ["columns", "a comment", "a threshold"],
        build: (): History => ({
          ...PLAIN,
          columns: ALL_NAMES.map((name) =>
            item(name, {
              quote,
              comment: name % COMMENTS.length,
              flag: name % 2 === 0,
            }),
          ),
          threshold: 45,
        }),
      })),
      ...PLACES.map((place) => ({
        name: `the file is in ${place}`,
        enters: [place, "an unknown key in a column"],
        build: (): History => ({
          ...PLAIN,
          place,
          spread: true,
          columns: [
            item(0, { extra: true, flag: true }),
            item(1, { extra: true }),
          ],
        }),
      })),
      {
        name: "a folder instead of a file",
        enters: ["a folder instead of a file"],
        build: (): History => ({ ...PLAIN, unreadable: true }),
      },
      {
        name: "an empty list",
        enters: ["default columns"],
        build: (): History => ({ ...PLAIN, columns: [] }),
      },
      ...(["text", "nested keys", "a list"] as const).map((unknown) => ({
        name: `an unknown key with ${unknown}`,
        enters: ["an unknown key", "columns"],
        build: (): History => ({ ...PLAIN, unknown, columns: [item(0)] }),
      })),
      ...MISTAKES.map((kind) => ({
        name: `a mistake: ${kind}`,
        enters: [kind],
        build: (): History => ({
          ...PLAIN,
          columns: [item(0), item(1)],
          mistake: { kind, at: 1 },
        }),
      })),
    ],
    bases: 1,
    fixed: [
      {
        name: "one column",
        history: { ...PLAIN, columns: [item(0)] },
      },
      {
        name: "a tab in the second column",
        history: {
          ...PLAIN,
          columns: [item(0)],
          mistake: { kind: "a tab", at: 1 },
        },
      },
    ],
  },
  model,
  reached,
  driver,
  check: (_history, trace, owed) => {
    const crash = differs("crash", LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    return (
      differs("answer", LAW, seen(trace, "answer"), owed.answer) ??
      differs("boards", LAW, seen(trace, "boards"), owed.boards) ??
      (owed.warnings === null
        ? undefined
        : differs("warnings", LAW, seen(trace, "warnings"), owed.warnings)) ??
      pass
    );
  },
  calibrations: [
    {
      name: "the name is cut short",
      law: LAW,
      history: { fixed: "one column" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer"
            ? { ...o, value: { columns: [["to", "To", false]], threshold: 30 } }
            : o,
        ),
    },
    {
      name: "the refusal names another line",
      law: LAW,
      history: { fixed: "a tab in the second column" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer"
            ? { ...o, value: { refused: "invalid_input", line: 1, says: true } }
            : o,
        ),
    },
  ],
});
