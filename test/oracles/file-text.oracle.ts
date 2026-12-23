/**
 * This oracle owns one promise about reading text for `--from`: input that is
 * not UTF-8 text is refused before any ticket is written. It owns
 * `src/adapters/cli/files.ts#readFrom` and `src/adapters/cli/files.ts#decodeText`,
 * checked on `kb ticket create --from` and `kb ticket update --from` with a
 * file or `-`, against every row of a real store.
 *
 * ```sh
 * kb ticket create --from latin-1.md        // → invalid_input, every row unchanged
 * kb ticket create --from café.md           // → created, "Café menu" stored exactly
 * kb ticket update OB1-1 --from old-utf8.md // → ticket_changed when the file has an old rev
 * kb ticket update OB1-1 --from -           // → invalid_input when stdin is not UTF-8 text
 * ```
 *
 * Why is a UTF-16 export without a byte-order mark refused? Its ASCII bytes are
 * valid UTF-8: a NUL byte follows every letter, and a file with a NUL character
 * is not text. Without that check an old export slips past the revision check
 * and overwrites a newer description.
 *
 * Each history says how the input was saved: UTF-8, UTF-8 with a byte-order
 * mark, latin-1, UTF-16 LE or BE with or without a mark, UTF-8 cut in the
 * middle of a character, or random bytes that are not text. The model answers
 * from the text, the encoding, the command, the source and whether an update's
 * file has an old revision; it never looks at bytes or production code.
 *
 * For every file given to `--from` that is not UTF-8 text, the command is
 * refused with `invalid_input` and nothing is written. Authority: Decision by
 * Hermanet Lay (GitHub hermanetlay), 2026-12-23. RFC-0002 §5. A refusal names
 * the file, or "standard input" for `-`, and says to save it as UTF-8. UTF-8
 * with a byte-order mark is UTF-8 text: the mark is not content. An update
 * whose UTF-8 file has an old revision is refused with `ticket_changed`, and a
 * fresh UTF-8 file is accepted and stored exactly.
 *
 * The driver encodes the file text as the history says, writes it to a file or
 * feeds it to stdin as bytes, runs the real CLI on a fresh store in a temporary
 * folder, and compares every row of the store before and after. It reads the
 * ticket back for the stored title, body and revision. The check compares the
 * exit code, error code, whether the message names its source and mentions
 * UTF-8, whether every row is unchanged, and the stored ticket.
 *
 * Limits: only `ticket create --from` and `ticket update --from`, without
 * `--force`, are checked. Error messages are compared only for naming the file
 * or standard input and mentioning UTF-8. Random bytes always include an
 * invalid byte; a byte sequence that is valid UTF-8 is read as UTF-8.
 */

import { Database } from "bun:sqlite";
import { Buffer } from "node:buffer";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer, Logger } from "effect";
import { TestClock } from "effect/testing";
import fc from "fast-check";
import { run } from "../../src/adapters/cli/index.ts";
import { Boards } from "../../src/core/boards.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { Tickets } from "../../src/core/tickets.ts";
import { type Run, seen, type Trace } from "./world.ts";

// ---------------------------------------------------------------------------
// Histories and the text they carry
// ---------------------------------------------------------------------------

const T0 = "2026-12-18T10:00:00Z";
const BOARD = "OB1";
const TICKET = "OB1-1";

const ENCODINGS = [
  "UTF-8",
  "UTF-8 with a byte-order mark",
  "latin-1",
  "UTF-16 LE",
  "UTF-16 LE with a byte-order mark",
  "UTF-16 BE",
  "UTF-16 BE with a byte-order mark",
  "UTF-8 cut in the middle of a character",
  "random bytes",
] as const;
type Encoding = (typeof ENCODINGS)[number];

const TEXTS = {
  "ASCII only": { title: "Fix login", body: "Plain words only" },
  "accented letters": { title: "Café menu", body: "Crème brûlée" },
  emoji: { title: "Ship 🚀", body: "Launch 🎉" },
  "accented letters and emoji": {
    title: "Café 🚀",
    body: "Crème brûlée 🎉",
  },
} as const;
type TextKind = keyof typeof TEXTS;

const ANY_TEXT: readonly TextKind[] = [
  "ASCII only",
  "accented letters",
  "emoji",
  "accented letters and emoji",
];
const MULTIBYTE: readonly TextKind[] = [
  "accented letters",
  "emoji",
  "accented letters and emoji",
];
const UTF16: readonly Encoding[] = [
  "UTF-16 LE",
  "UTF-16 LE with a byte-order mark",
  "UTF-16 BE",
  "UTF-16 BE with a byte-order mark",
];

type Command = "create" | "update";
type Source = "file" | "stdin";

interface History {
  readonly command: Command;
  readonly source: Source;
  readonly text: TextKind;
  readonly encoding: Encoding;
  /** The ticket changes after the export, so the update file is old. */
  readonly stale: boolean;
  /** Bytes around the invalid byte of a random-bytes history. */
  readonly junkBefore: readonly number[];
  readonly junkAfter: readonly number[];
}

const SEED = { title: "Old title", body: "Old body" };
const NEWER = { title: "Newer title", body: "Newer body" };

const bytesArb = fc.array(fc.integer({ min: 0, max: 255 }), {
  maxLength: 12,
});

const branch = (
  encodings: readonly Encoding[],
  texts: readonly TextKind[],
): fc.Arbitrary<History> =>
  fc.record<History>({
    command: fc.constantFrom<Command>("create", "update"),
    source: fc.constantFrom<Source>("file", "stdin"),
    text: fc.constantFrom(...texts),
    encoding: fc.constantFrom(...encodings),
    stale: fc.boolean(),
    junkBefore: bytesArb,
    junkAfter: bytesArb,
  });

const arbitrary: fc.Arbitrary<History> = fc.oneof(
  {
    weight: 3,
    arbitrary: branch(
      ["UTF-8", "UTF-8 with a byte-order mark", ...UTF16],
      ANY_TEXT,
    ),
  },
  { weight: 1, arbitrary: branch(["latin-1"], ["accented letters"]) },
  {
    weight: 2,
    arbitrary: branch(["UTF-8 cut in the middle of a character"], MULTIBYTE),
  },
  { weight: 2, arbitrary: branch(["random bytes"], ANY_TEXT) },
);

const history = (
  command: Command,
  source: Source,
  text: TextKind,
  encoding: Encoding,
  stale = false,
): History => ({
  command,
  source,
  text,
  encoding,
  stale,
  junkBefore: [],
  junkAfter: [],
});

const noMarkAscii = (h: History): boolean =>
  (h.encoding === "UTF-16 LE" || h.encoding === "UTF-16 BE") &&
  h.text === "ASCII only";

const reached = (h: History): string[] => [
  h.encoding,
  `${h.command} from ${h.source}`,
  ...(h.command === "update"
    ? [h.stale ? "update with an old revision" : "update with a fresh revision"]
    : []),
  ...(noMarkAscii(h) ? ["utf-16 without a mark, ASCII text"] : []),
];

const STATES = [
  ...ENCODINGS,
  "create from file",
  "create from stdin",
  "update from file",
  "update from stdin",
  "update with an old revision",
  "update with a fresh revision",
  "utf-16 without a mark, ASCII text",
];

const COMMANDS: readonly Command[] = ["create", "update"];
const SOURCES: readonly Source[] = ["file", "stdin"];

const constructed = (() => {
  const list: Array<{
    readonly name: string;
    readonly enters: readonly string[];
    readonly build: () => History;
  }> = [];
  for (const [i, encoding] of ENCODINGS.entries()) {
    for (const command of COMMANDS) {
      for (const source of SOURCES) {
        const text: TextKind =
          encoding === "latin-1"
            ? "accented letters"
            : i % 2 === 0
              ? "accented letters and emoji"
              : "accented letters";
        const stale =
          command === "update" && (i + (source === "stdin" ? 1 : 0)) % 2 === 0;
        const h: History = {
          command,
          source,
          text,
          encoding,
          stale,
          junkBefore: [0xde, 0xad],
          junkAfter: [0xbe, 0xef],
        };
        list.push({
          name: `${command} from ${source}: ${encoding}`,
          enters: reached(h),
          build: (): History => ({ ...h }),
        });
      }
    }
  }
  // UTF-16 without a mark, of ASCII text, is valid UTF-8 full of NUL bytes.
  for (const encoding of ["UTF-16 LE", "UTF-16 BE"] as const) {
    for (const command of COMMANDS) {
      for (const source of SOURCES) {
        const stale = command === "update" && source === "stdin";
        const h: History = {
          command,
          source,
          text: "ASCII only",
          encoding,
          stale,
          junkBefore: [],
          junkAfter: [],
        };
        list.push({
          name: `${command} from ${source}: ${encoding} without a mark, ASCII text`,
          enters: reached(h),
          build: (): History => ({ ...h }),
        });
      }
    }
  }
  return list;
})();

const FIXED = [
  {
    name: "a latin-1 file on create",
    history: history("create", "file", "accented letters", "latin-1"),
  },
  {
    name: "a fresh UTF-8 file on update",
    history: history("update", "file", "emoji", "UTF-8"),
  },
  {
    name: "an old UTF-8 file on update",
    history: history("update", "file", "accented letters", "UTF-8", true),
  },
  {
    name: "a UTF-8 file with a byte-order mark on create",
    history: history(
      "create",
      "file",
      "accented letters and emoji",
      "UTF-8 with a byte-order mark",
    ),
  },
] as const;

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

interface Stored {
  readonly title: string;
  readonly body: string;
  readonly rev: number;
}

interface Outcome {
  readonly exit: number;
  readonly code: string | null;
  readonly namedSource: boolean | null;
  readonly saysUtf8: boolean | null;
  readonly unchanged: boolean;
  readonly stored: Stored | null;
}

const utf8Text = (encoding: Encoding): boolean =>
  encoding === "UTF-8" || encoding === "UTF-8 with a byte-order mark";

/** Answers from how the history says the input was saved, never from bytes. */
const model = (h: History): Outcome => {
  if (!utf8Text(h.encoding)) {
    const stored: Stored | null =
      h.command === "create"
        ? null
        : h.stale
          ? { ...NEWER, rev: 2 }
          : { ...SEED, rev: 1 };
    return {
      exit: 2,
      code: "invalid_input",
      namedSource: true,
      saysUtf8: true,
      unchanged: true,
      stored,
    };
  }
  const text = TEXTS[h.text];
  if (h.command === "create")
    return {
      exit: 0,
      code: null,
      namedSource: null,
      saysUtf8: null,
      unchanged: false,
      stored: { title: text.title, body: text.body, rev: 1 },
    };
  if (h.stale)
    return {
      exit: 24,
      code: "ticket_changed",
      namedSource: null,
      saysUtf8: null,
      unchanged: true,
      stored: { ...NEWER, rev: 2 },
    };
  return {
    exit: 0,
    code: null,
    namedSource: null,
    saysUtf8: null,
    unchanged: false,
    stored: { title: text.title, body: text.body, rev: 2 },
  };
};

// ---------------------------------------------------------------------------
// The driver: bytes, a real CLI, and a real store in a temporary folder
// ---------------------------------------------------------------------------

const snapshot = (home: string): string => {
  const db = new Database(join(home, "kb.sqlite"));
  try {
    const tables = (
      db
        .query(
          "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name != 'effect_sql_migrations' order by name",
        )
        .all() as { readonly name: string }[]
    ).map((row) => row.name);
    const rows: Record<string, unknown[]> = {};
    for (const table of tables)
      rows[table] = (
        db.query(`select * from ${table} order by rowid`).all() as object[]
      ).map((row) => ({ ...row }));
    return JSON.stringify(rows);
  } finally {
    db.close();
  }
};

const utf16Bytes = (text: string, little: boolean): number[] => {
  const bytes: number[] = [];
  const push = (unit: number) => {
    if (little) bytes.push(unit & 0xff, unit >>> 8);
    else bytes.push(unit >>> 8, unit & 0xff);
  };
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp <= 0xffff) push(cp);
    else {
      const v = cp - 0x10000;
      push(0xd800 + (v >>> 10));
      push(0xdc00 + (v & 0x3ff));
    }
  }
  return bytes;
};

const encode = (h: History, text: string): Uint8Array => {
  const utf8 = () => new TextEncoder().encode(text);
  switch (h.encoding) {
    case "UTF-8":
      return utf8();
    case "UTF-8 with a byte-order mark":
      return Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8()]);
    case "latin-1": {
      const bytes: number[] = [];
      for (const ch of text) {
        const cp = ch.codePointAt(0) as number;
        if (cp > 0xff) throw new Error(`not latin-1: ${ch}`);
        bytes.push(cp);
      }
      return Uint8Array.from(bytes);
    }
    case "UTF-16 LE":
      return Uint8Array.from(utf16Bytes(text, true));
    case "UTF-16 LE with a byte-order mark":
      return Uint8Array.from([0xff, 0xfe, ...utf16Bytes(text, true)]);
    case "UTF-16 BE":
      return Uint8Array.from(utf16Bytes(text, false));
    case "UTF-16 BE with a byte-order mark":
      return Uint8Array.from([0xfe, 0xff, ...utf16Bytes(text, false)]);
    case "UTF-8 cut in the middle of a character": {
      const whole = utf8();
      for (let i = 0; i < whole.length; i++) {
        const b = whole[i] as number;
        if (b >= 0xc2 && b <= 0xf4) return whole.slice(0, i + 1);
      }
      throw new Error("text has no multi-byte character");
    }
    case "random bytes":
      return Uint8Array.from([...h.junkBefore, 0xff, ...h.junkAfter]);
  }
};

/**
 * For a valid UTF-8 stdin history, one Buffer lets a reader that still joins
 * strings decode it; an old-revision update splits inside a character, which a
 * strict per-chunk decoder rejects and a single whole decode accepts.
 */
const stdinChunks = (h: History, bytes: Uint8Array): Buffer[] => {
  const valid = utf8Text(h.encoding);
  let cut = -1;
  if (valid && h.command === "update" && h.stale) {
    const start = h.encoding === "UTF-8 with a byte-order mark" ? 3 : 0;
    for (let i = start; i < bytes.length; i++) {
      const b = bytes[i] as number;
      if (b >= 0xc2 && b <= 0xf4) {
        cut = i + 1;
        break;
      }
    }
  }
  if (cut <= 0 || cut >= bytes.length)
    cut = valid ? bytes.length : Math.max(1, Math.floor(bytes.length / 2));
  if (cut >= bytes.length) return [Buffer.from(bytes)];
  return [
    Buffer.from(bytes.subarray(0, cut)),
    Buffer.from(bytes.subarray(cut)),
  ];
};

const onStore = <A>(home: string, dir: string, body: Run<A>): Promise<A> => {
  process.env.KB_HOME = home;
  process.env.HOME = dir;
  process.env.XDG_DATA_HOME = join(dir, "data");
  process.env.XDG_CONFIG_HOME = "/nonexistent/kb-oracle";
  const program = Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse(T0));
    return yield* body;
  });
  return Effect.runPromise(
    Effect.scoped(
      Effect.provide(
        program,
        Layer.mergeAll(CoreLiveWith(), TestClock.layer(), Logger.layer([])),
      ),
    ) as Effect.Effect<A>,
  );
};

const createText = (text: { title: string; body: string }): string =>
  `---\ntitle: ${text.title}\n---\n${text.body}\n`;

/** Puts new values into an exported file, keeping its id, rev and timestamps. */
const editExport = (exported: string, title: string, body: string): string => {
  const lines = exported.split("\n");
  const closing = lines.indexOf("---", 1);
  if (closing < 0) throw new Error("an export has closing frontmatter");
  const head = lines
    .slice(0, closing)
    .map((line) => (line.startsWith("title: ") ? `title: ${title}` : line));
  return [...head, "---", body, ""].join("\n");
};

const driver = async (
  h: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "kb-file-text-oracle-"));
  const home = join(dir, "store");
  const saved = {
    KB_HOME: process.env.KB_HOME,
    HOME: process.env.HOME,
    XDG_DATA_HOME: process.env.XDG_DATA_HOME,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  };
  try {
    let text = h.command === "create" ? createText(TEXTS[h.text]) : "";
    let ticket = TICKET;
    await onStore(
      home,
      dir,
      Effect.gen(function* () {
        const boards = yield* Boards;
        yield* boards.create({ name: "Oracle Board" });
        if (h.command !== "update") return;
        const tickets = yield* Tickets;
        const created = yield* tickets.create({
          board: BOARD,
          title: SEED.title,
          body: SEED.body,
        });
        ticket = created.id;
        const exported = yield* tickets.export({ id: ticket });
        const named = TEXTS[h.text];
        text = editExport(exported, named.title, named.body);
        if (h.stale)
          yield* tickets.update({
            id: ticket,
            title: NEWER.title,
            body: NEWER.body,
          });
      }),
    );

    const bytes = encode(h, text);
    const file = join(dir, "input.md");
    let from = "-";
    let chunks: Buffer[] = [];
    if (h.source === "file") {
      writeFileSync(file, bytes);
      from = file;
    } else chunks = stdinChunks(h, bytes);

    const before = snapshot(home);
    let next = 0;
    let stderr = "";
    const env: Record<string, string> = {
      HOME: dir,
      KB_HOME: home,
      XDG_DATA_HOME: join(dir, "data"),
      XDG_CONFIG_HOME: "/nonexistent/kb-oracle",
    };
    if (process.env.KB_SQLITE_LIB !== undefined)
      env.KB_SQLITE_LIB = process.env.KB_SQLITE_LIB;
    const exit = await run(
      h.command === "create"
        ? ["ticket", "create", "--from", from, "--board", BOARD, "--json"]
        : ["ticket", "update", ticket, "--from", from, "--json"],
      {
        stdout: () => {},
        stderr: (s) => {
          stderr += s;
        },
        tty: false,
        stdin: { read: () => chunks[next++] ?? null },
        env,
      },
    );
    const after = snapshot(home);

    let code: string | null = null;
    let message = "";
    for (const line of stderr.split("\n")) {
      try {
        const value = JSON.parse(line) as {
          readonly code?: unknown;
          readonly message?: unknown;
        };
        if (typeof value.code === "string") {
          code = value.code;
          if (typeof value.message === "string") message = value.message;
          break;
        }
      } catch {
        // Warnings are not the command's error.
      }
    }
    const invalid = code === "invalid_input";
    const namedSource = invalid
      ? message.includes(h.source === "stdin" ? "standard input" : file)
      : null;
    const saysUtf8 = invalid ? /utf-8/i.test(message) : null;
    const stored = await onStore(
      home,
      dir,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        return yield* Effect.match(tickets.get({ id: ticket }), {
          onSuccess: (view) => ({
            title: view.title,
            body: view.body,
            rev: view.rev,
          }),
          onFailure: () => null,
        });
      }),
    );
    const result: Outcome = {
      exit,
      code,
      namedSource,
      saysUtf8,
      unchanged: before === after,
      stored,
    };
    observe("result", result);
  } catch (error) {
    observe("crash", String(error));
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
};

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const LAW = "file-text";

const corruptResult =
  (value: Outcome) =>
  (trace: Trace): Trace =>
    trace.map((o) => (o.checkpoint === "result" ? { ...o, value } : o));

oracleProperty({
  id: "file-text",
  owns: [
    "src/adapters/cli/files.ts#readFrom",
    "src/adapters/cli/files.ts#decodeText",
  ],
  law: {
    statement:
      "For every file given to `--from` that is not UTF-8 text, the command is refused with `invalid_input` and nothing is written.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. RFC-0002 §5.",
    limits:
      "Only `ticket create --from` and `ticket update --from` without `--force`, with a file or `-`, are checked. Errors are compared only for naming the file or standard input and mentioning UTF-8. Random bytes always include an invalid byte; a byte sequence that is valid UTF-8 is read as UTF-8.",
  },
  histories: {
    arbitrary,
    runs: 30,
    fixedSeeds: [71],
    states: STATES,
    constructed,
    bases: 1,
    fixed: FIXED,
  },
  model,
  reached,
  driver,
  check: (_h, trace, expected) =>
    differs("crash", LAW, seen(trace, "crash"), undefined) ??
    differs("result", LAW, seen(trace, "result"), expected) ??
    pass,
  calibrations: [
    {
      name: "the latin-1 file is accepted",
      law: LAW,
      history: { fixed: "a latin-1 file on create" },
      corrupt: corruptResult({
        exit: 0,
        code: null,
        namedSource: null,
        saysUtf8: null,
        unchanged: false,
        stored: {
          title: TEXTS["accented letters"].title,
          body: TEXTS["accented letters"].body,
          rev: 1,
        },
      }),
    },
    {
      name: "the old UTF-8 file overwrites the ticket",
      law: LAW,
      history: { fixed: "an old UTF-8 file on update" },
      corrupt: corruptResult({
        exit: 0,
        code: null,
        namedSource: null,
        saysUtf8: null,
        unchanged: false,
        stored: {
          title: TEXTS["accented letters"].title,
          body: TEXTS["accented letters"].body,
          rev: 2,
        },
      }),
    },
  ],
});
