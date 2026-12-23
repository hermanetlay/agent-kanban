/**
 * This oracle owns the promise that a ticket survives a trip through a markdown
 * file: what `export` and `template` write, `createFromMarkdown` and
 * `updateFromMarkdown` read back as the same values, or refuse without writing.
 * It owns `src/core/markdown.ts` and the markdown entry points of
 * `src/core/tickets.ts`, checked on the tickets that `Tickets` returns.
 *
 * ```ts
 * updateFromMarkdown({ id, text: export(id) }) // → the same ticket, the same rev, no warnings
 * create({ title, body: "hello\r\n" }) // → body "hello"
 * updateFromMarkdown({ id, text: staleExport }) // → ticket_changed, nothing written
 * createFromMarkdown({ text: "---\ntitle: T # hint\n---\n" }) // → title "T"
 * createFromMarkdown({ text: filledInTemplate }) // → a ticket with the uncommented values
 * ```
 *
 * An export carries the ticket's revision, and an editor that saves the file
 * with a byte-order mark turns `---` into `\ufeff---`. A reader that looks for a
 * first line equal to `---` then sees no frontmatter at all. It takes the whole
 * file as the description, never sees the revision, and overwrites newer work.
 *
 * Three parts make this easy to get wrong. The opening line decides whether
 * there is any frontmatter. A value can be written plain, in single quotes or in
 * double quotes, and a hint (` # ...`) can follow it. The revision goes up only
 * when the title, the description or the tags change.
 *
 * Round trip: for every ticket `kb` accepts, importing its unedited export
 * changes nothing and prints no warning (RFC-0002 section 5, TC-MD-004). A title
 * may hold line breaks, quotes and `#`.
 *
 * Stored description: for every description, however it was written, `kb` stores
 * it with LF line endings and no trailing newlines, and otherwise unchanged. If
 * only imports did this, a description set by `create` would change on its first
 * round trip and take the revision with it.
 *
 * No lost edits: for every export whose ticket has since had its title,
 * description or tags changed, an unforced import fails with `ticket_changed`
 * and writes nothing, also when the file has a byte-order mark, a space after
 * the opening `---`, or CRLF line endings. README: "It refuses to overwrite a
 * change someone else made while you were editing".
 *
 * Hints: for every value in the frontmatter, adding ` # hint` after it does not
 * change what is read. A `#` inside quotes, or with no space before it, is part
 * of the value, as in YAML.
 *
 * Template: for every board and every choice of optional lines, the template
 * with a title filled in and those lines uncommented creates a ticket with
 * exactly those values, when the example link's ticket exists. A board with no
 * relationship types gets no link lines. Decision by Hermanet Lay (GitHub
 * hermanetlay), 2026-12-22: leave the link lines out. Without a board, the
 * examples are the placeholders `<column id>` and `<BOARD ID>-1` with the default
 * types, and the template still creates a ticket once a title is added.
 *
 * Rejected files: for every file that can't be parsed, import fails with
 * `invalid_input` and the line number, and writes nothing. That includes a file
 * with a repeated key, because one of its values would be lost, and tags written
 * one `- tag` per line. Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-22: refuse repeated keys, and keep refusing one tag per line.
 *
 * Readable export: for every ticket, a YAML parser reads the exported
 * frontmatter as exactly the ticket's values. `kb` reads every value as text, so
 * it cannot see that `title: 1e3` is a number to every other tool; a tag or a
 * column named `true` has the same trap. A title made only of ordinary words is
 * written without quotes.
 *
 * Update: for every file that parses, update replaces the description, and the
 * title and tags when present. A different `id` is refused, and a forced update
 * skips the revision check. Differing `column`, `links` or `archived` values,
 * and unknown keys, only give a warning. The revision goes up by one when
 * something changed, and otherwise stays.
 *
 * Create: for every file, create needs a title and warns about unknown keys. A
 * description over 64 KiB, measured as stored, is refused.
 *
 * Input that isn't text: a file or a description that isn't text is refused with
 * `invalid_input`, and nothing is written. Decision by Hermanet Lay (GitHub
 * hermanetlay), 2026-12-22.
 *
 * The model never reads markdown. A history holds the intended values and how
 * each one is written; the driver renders the file, and the model answers from
 * the values. Every history runs the real services on its own in-memory SQLite
 * store, with a clock that moves between the steps so a rewritten ticket shows
 * a new `updated`. The check compares the returned outcome and the stored ticket.
 *
 * Limits: a tab before `#` is left out, because the format does not say what it
 * means. SQLite stores UTF-8, so lone surrogates never reach a file. When a
 * file has both a different `id` and an old revision, either failure is accepted.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Cause, Effect, Exit, Layer } from "effect";
import { TestClock } from "effect/testing";
import fc from "fast-check";
import { Boards, BoardsLive } from "../../src/core/boards.ts";
import { DbLive } from "../../src/core/db.ts";
import { FaultsNoop } from "../../src/core/faults.ts";
import { Links, LinksLive } from "../../src/core/links.ts";
import { Markdown } from "../../src/core/markdown.ts";
import { migrate } from "../../src/core/migrations.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { Tickets, TicketsLive } from "../../src/core/tickets.ts";

// New boards read ~/.config/kb/config.yaml. The oracle must not depend on it.
process.env.XDG_CONFIG_HOME = "/nonexistent/kb-oracle";

// ---------------------------------------------------------------------------
// The world: the real services on an in-memory store
// ---------------------------------------------------------------------------

const T0 = "2026-12-18T10:00:00Z";
const T1 = "2026-12-18T11:00:00Z";
const BOARD = "OB1";
const COLUMNS = ["backlog", "todo", "in-progress", "review", "done"];

// biome-ignore lint/suspicious/noExplicitAny: service requirements are provided by `world`
type Run<A> = Effect.Effect<A, any, any>;

const at = (time: string) => TestClock.setTime(Date.parse(time));

const world = <A>(body: Run<A>): Promise<A> => {
  const store = Layer.effectDiscard(migrate).pipe(
    Layer.provideMerge(SqliteLive(":memory:")),
  );
  const layer = Layer.mergeAll(
    BoardsLive,
    TicketsLive,
    LinksLive,
    DbLive,
    FaultsNoop,
    TestClock.layer(),
  ).pipe(Layer.provideMerge(store));
  const program = Effect.gen(function* () {
    yield* at(T0);
    yield* (yield* Boards).create({ name: "Oracle Board" });
    return yield* body;
  });
  return Effect.runPromise(
    Effect.scoped(Effect.provide(program, layer)) as Effect.Effect<A>,
  );
};

interface Link {
  readonly type: string;
  readonly to: string;
}

/** What a caller sees of a ticket, with links in a fixed order. */
interface Seen {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly links: readonly Link[];
  readonly column: string;
  readonly archived: boolean;
  readonly rev: number;
  readonly created: string;
  readonly updated: string;
}

const byLink = (a: Link, b: Link) =>
  `${a.type} ${a.to}` < `${b.type} ${b.to}` ? -1 : 1;

const see = (t: Seen): Seen => ({
  title: t.title,
  body: t.body,
  tags: [...t.tags],
  links: t.links.map((l) => ({ type: l.type, to: l.to })).sort(byLink),
  column: t.column,
  archived: t.archived,
  rev: t.rev,
  created: t.created,
  updated: t.updated,
});

type Observe = (checkpoint: string, value: unknown) => void;

/** Runs a history. A crash is an observation too, so the check can reject it. */
const drive = (observe: Observe, body: Run<void>): Promise<void> =>
  world(body).catch((error: unknown) => {
    observe("crash", String(error));
  });

const getTicket = (id: string): Run<Seen> =>
  Effect.gen(function* () {
    return see(yield* (yield* Tickets).get({ id }));
  });

/** An import's outcome as data: the ticket and warnings, or the failure. */
const outcome = (
  run: Run<{ readonly ticket: Seen; readonly warnings: readonly string[] }>,
): Run<unknown> =>
  Effect.map(Effect.exit(run), (exit) => {
    if (Exit.isSuccess(exit))
      return {
        ticket: see(exit.value.ticket),
        warnings: [...exit.value.warnings],
      };
    const error = (Cause.squash(exit.cause) ?? {}) as {
      code?: string;
      line?: number;
      message?: string;
      expected_rev?: number;
      current_rev?: number;
    };
    if (error.code === "ticket_changed")
      return {
        code: error.code,
        expected_rev: error.expected_rev,
        current_rev: error.current_rev,
      };
    const line = /\bline (\d+)\b/.exec(error.message ?? "")?.[1];
    return {
      code: error.code ?? `unexpected: ${error.message}`,
      line: line === undefined ? null : Number(line),
      field: error.line ?? null,
    };
  });

const importAs = (
  via: "create" | "update",
  id: string,
  text: string,
  board?: string,
) =>
  outcome(
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      return via === "create"
        ? yield* tickets.createFromMarkdown(
            board === undefined ? { text } : { text, board },
          )
        : yield* tickets.updateFromMarkdown({ id, text });
    }),
  );

type Trace = ReadonlyArray<{ checkpoint: string; value: unknown }>;

/** No law allows a crash: each one promises a ticket or a named failure. */
const noCrash = (law: string, trace: Trace) =>
  differs("crash", law, seen(trace, "crash"), undefined);

const seen = (trace: Trace, checkpoint: string) =>
  trace.find((o) => o.checkpoint === checkpoint)?.value;

// ---------------------------------------------------------------------------
// The model's one rule about text, and the shared grammar
// ---------------------------------------------------------------------------

/** The stored form of a description: its lines, without the empty ones at the end. */
const stored = (body: string): string => {
  const lines = body.split(/\r\n|\r|\n/);
  while (lines.at(-1) === "") lines.pop();
  return lines.join("\n");
};

// Text is a list of pieces, so that the tokens the format gives a meaning turn
// up often and next to each other.
const pieces = (tokens: readonly string[], maxLength = 8) =>
  fc.array(
    fc.oneof(
      { weight: 4, arbitrary: fc.constantFrom(...tokens) },
      { weight: 1, arbitrary: fc.string({ unit: "binary", maxLength: 3 }) },
    ),
    { maxLength },
  );

const TITLE_TOKENS = [
  "a",
  "Fix",
  " ",
  "'",
  '"',
  ":",
  ": ",
  "#",
  " #",
  "\\",
  "[",
  "]",
  "{",
  ",",
  "-",
  "é",
  "1",
  "true",
  "\n",
  "\r",
  "\t",
];
const BODY_TOKENS = [
  "a",
  " ",
  "---",
  "title: x",
  "# h",
  "\n",
  "\n",
  "\r\n",
  "\r",
  "\t",
  "é",
];

/** `kb` refuses a blank title, so a blank one gets a letter. */
const legalTitle = (parts: readonly string[]): string => {
  const title = parts.join("");
  return title.trim() === "" ? `T${title}` : title;
};

const tagsArb = fc.uniqueArray(
  fc.constantFrom("auth", "bug", "a-b", "c_d", "true", "1"),
  { maxLength: 4 },
);

// "blocks>1": this ticket blocks ticket 1. "blocks<1": ticket 1 blocks this one.
const linksArb = fc.uniqueArray(
  fc.constantFrom("blocks>1", "blocks<1", "blocks>2", "blocks<2", "relates>1"),
  { maxLength: 4 },
);

const linkOf = (link: string): Link => {
  const to = `${BOARD}-${link.at(-1)}`;
  if (link.startsWith("relates")) return { type: "relates", to };
  if (link.startsWith("null"))
    return { type: link.includes(">") ? "null" : "true", to };
  return { type: link.includes(">") ? "blocks" : "is-blocked-by", to };
};

/** Two tickets to link to, and a relationship type that is its own inverse. */
const neighbours: Run<void> = Effect.gen(function* () {
  yield* (yield* Boards).addRelType({ id: "relates", inverse: "relates" });
  const tickets = yield* Tickets;
  yield* tickets.create({ title: "One" });
  yield* tickets.create({ title: "Two" });
});

const SUBJECT = `${BOARD}-3`;

// Legal tags, columns and types that YAML reads as something other than text.
const TRAPS = ["null", "1e3", "0x1f", "-"];
const TICKET_COLUMNS = [...COLUMNS, "1", "true"];

// ---------------------------------------------------------------------------
// Round trip
// ---------------------------------------------------------------------------

interface TicketHistory {
  title: string[];
  body: string[];
  tags: string[];
  links: string[];
  column: number;
  archived: boolean;
}

const ticketArb: fc.Arbitrary<TicketHistory> = fc.record({
  title: pieces(TITLE_TOKENS),
  body: pieces(BODY_TOKENS),
  tags: fc.uniqueArray(
    fc.constantFrom("auth", "bug", "a-b", "c_d", "true", "1", ...TRAPS),
    { maxLength: 4 },
  ),
  links: fc.uniqueArray(
    fc.constantFrom(
      "blocks>1",
      "blocks<1",
      "blocks>2",
      "blocks<2",
      "relates>1",
      "null>2",
      "null<2",
    ),
    { maxLength: 4 },
  ),
  column: fc.integer({ min: 0, max: TICKET_COLUMNS.length - 1 }),
  archived: fc.boolean(),
});

interface TicketPlan {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly links: readonly string[];
  readonly column: number;
  readonly archived: boolean;
}

/**
 * The ticket a plan creates: revision 1 and the first time. Archiving removes a
 * ticket's links (TC-LNK-019).
 */
const ticketOf = (p: TicketPlan): Seen => ({
  title: p.title,
  body: stored(p.body),
  tags: [...p.tags].sort(),
  links: p.archived ? [] : p.links.map(linkOf).sort(byLink),
  column: TICKET_COLUMNS[p.column] ?? "",
  archived: p.archived,
  rev: 1,
  created: T0,
  updated: T0,
});

const makeTicket = (p: TicketPlan): Run<string> =>
  Effect.gen(function* () {
    yield* neighbours;
    const boards = yield* Boards;
    yield* boards.addColumn({ name: "1" });
    yield* boards.addColumn({ name: "true" });
    yield* boards.addRelType({ id: "null", inverse: "true" });
    const tickets = yield* Tickets;
    const { id } = yield* tickets.create({
      title: p.title,
      body: p.body,
      tags: p.tags,
      column: TICKET_COLUMNS[p.column] ?? "",
    });
    for (const link of p.links) {
      const to = `${BOARD}-${link.at(-1)}`;
      const type = link.slice(0, -2);
      yield* (yield* Links).link(
        link.includes(">")
          ? { from: id, type, to }
          : { from: to, type, to: id },
      );
    }
    if (p.archived) yield* tickets.archive({ id });
    return id;
  });

oracleProperty({
  id: "markdown-round-trip",
  owns: [
    "src/core/markdown.ts",
    "src/core/yaml-lines.ts",
    "src/core/tickets.ts#exportTicket",
  ],
  law: {
    statement:
      "For every ticket kb accepts, importing its unedited export changes nothing and prints no warning.",
    authority:
      'RFC-0002 section 5, Update; TC-MD-004: "round trip of an unchanged ticket changes nothing".',
    limits: "Lone surrogates never reach a file, because SQLite stores UTF-8.",
  },
  histories: {
    arbitrary: ticketArb,
    runs: 60,
    fixedSeeds: [11],
    states: [
      "title has a line break",
      "title looks quoted",
      "title holds a hint",
      "body ends in a line break",
      "archived",
    ],
    constructed: [
      {
        name: "a title over two lines",
        enters: ["title has a line break"],
        build: (h): TicketHistory => ({ ...h, title: ["Fix", "\n", "a"] }),
      },
      {
        name: "a title in quotes",
        enters: ["title looks quoted"],
        build: (h): TicketHistory => ({ ...h, title: ["'", "a", "'"] }),
      },
      {
        name: "a title in double quotes",
        enters: ["title looks quoted"],
        build: (h): TicketHistory => ({ ...h, title: ['"', "a", '"'] }),
      },
      {
        name: "a title with a hash after a space",
        enters: ["title holds a hint"],
        build: (h): TicketHistory => ({ ...h, title: ["Fix", " #", "1"] }),
      },
      {
        name: "a description with a final line break",
        enters: ["body ends in a line break"],
        build: (h): TicketHistory => ({ ...h, body: ["a", "\n"] }),
      },
      {
        name: "an archived ticket",
        enters: ["archived"],
        build: (h): TicketHistory => ({ ...h, archived: true }),
      },
    ],
    fixed: [
      {
        name: "the RFC's example",
        history: {
          title: ["Fix", " ", "a"],
          body: ["a"],
          tags: ["auth", "bug"],
          links: ["blocks<1"],
          column: 2,
          archived: false,
        },
      },
    ],
  },
  resolve: (h) => ({ ...h, title: legalTitle(h.title), body: h.body.join("") }),
  // The ticket the plan created, untouched.
  model: ticketOf,
  reached: (p) => [
    ...(/[\r\n]/.test(p.title) ? ["title has a line break"] : []),
    ...(/^['"]/.test(p.title) ? ["title looks quoted"] : []),
    ...(p.title.includes(" #") ? ["title holds a hint"] : []),
    ...(/[\r\n]$/.test(p.body) ? ["body ends in a line break"] : []),
    ...(p.archived ? ["archived"] : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const id = yield* makeTicket(p);
        const tickets = yield* Tickets;
        yield* at(T1);
        const text = yield* tickets.export({ id });
        const { created, updated } = yield* Markdown.parse(text);
        observe("times", [created, updated]);
        observe("import", yield* importAs("update", id, text));
        observe("stored", yield* getTicket(id));
      }),
    ),
  check: (_p, trace, ticket) =>
    noCrash("round trip", trace) ??
    differs("times", "round trip", seen(trace, "times"), [
      ticket.created,
      ticket.updated,
    ]) ??
    differs("import", "round trip", seen(trace, "import"), {
      ticket,
      warnings: [],
    }) ??
    differs("stored", "round trip", seen(trace, "stored"), ticket) ??
    pass,
  calibrations: [
    {
      name: "the import bumps the revision",
      law: "round trip",
      history: { fixed: "the RFC's example" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "stored"
            ? { ...o, value: { ...(o.value as Seen), rev: 2 } }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Readable export
// ---------------------------------------------------------------------------

// Titles that YAML reads as a number, a boolean, null, a comment or a structure.
const YAML_TITLES = [
  "1e3",
  "0x1F",
  "0o17",
  "+1.5",
  ".inf",
  ".nan",
  "1.",
  "true",
  "Null",
  "~",
  "a: b",
  "a:",
  "a #b",
  "- a",
  "? a",
  "[a",
  "{a",
  "*a",
  "&a",
  "!a",
  "%a",
  "@a",
  "`a",
  "|",
  ">",
  "'a'",
  '"a"',
  " a",
  "a ",
  "a\tb",
  "a\nb",
  "\u0000",
  "a\u0000b",
  "a\u001fb",
];

/** An outside YAML reader's view of the frontmatter. */
const readYaml = (text: string): unknown => {
  const front = text.slice(4, text.indexOf("\n---\n"));
  try {
    const read = Bun.YAML.parse(front) as Record<string, unknown>;
    const links = read.links as Link[];
    return { ...read, links: [...links].sort(byLink) };
  } catch (error) {
    return `unreadable: ${String(error)}`;
  }
};

oracleProperty({
  id: "markdown-readable-export",
  owns: ["src/core/markdown.ts#write", "src/core/tickets.ts#exportTicket"],
  law: {
    statement:
      "For every ticket, a YAML parser reads the exported frontmatter as exactly the ticket's values.",
    authority:
      "RFC-0002 section 5, the format, Export, and when a title is quoted.",
    limits:
      "The reader is Bun's YAML 1.2 parser. It accepts the characters U+007F to U+009F unescaped, and a stricter reader may not. An older YAML 1.1 reader takes more words, such as yes and off, as booleans. Quotes that YAML does not need are not rejected.",
  },
  histories: {
    arbitrary: ticketArb,
    runs: 60,
    fixedSeeds: [17],
    states: ["YAML would change the title", "YAML would change another value"],
    constructed: [
      ...YAML_TITLES.map((title) => ({
        name: `title ${JSON.stringify(title)}`,
        enters: ["YAML would change the title"],
        build: (h: TicketHistory): TicketHistory => ({
          ...h,
          title: [...title],
        }),
      })),
      {
        name: "tags, column and link types that look like other values",
        enters: ["YAML would change another value"],
        build: (h): TicketHistory => ({
          ...h,
          tags: ["null", "1e3", "-", "true"],
          links: ["null>2", "null<2"],
          column: 6,
          archived: false,
        }),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "plain values",
        history: {
          title: ["Fix", " ", "a"],
          body: ["a"],
          tags: ["auth", "bug"],
          links: ["blocks<1"],
          column: 2,
          archived: false,
        },
      },
    ],
  },
  resolve: (h) => ({ ...h, title: legalTitle(h.title), body: h.body.join("") }),
  model: (p) => {
    const { body: _body, ...values } = ticketOf(p);
    return { id: SUBJECT, ...values };
  },
  reached: (p) => [
    ...(YAML_TITLES.includes(p.title) ? ["YAML would change the title"] : []),
    ...(p.column > 4 || p.tags.some((t) => TRAPS.includes(t))
      ? ["YAML would change another value"]
      : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const id = yield* makeTicket(p);
        observe("yaml", readYaml(yield* (yield* Tickets).export({ id })));
      }),
    ),
  check: (_p, trace, values) =>
    noCrash("readable export", trace) ??
    differs("yaml", "readable export", seen(trace, "yaml"), values) ??
    pass,
  calibrations: [
    {
      name: "the title is read as a number",
      law: "readable export",
      history: { fixed: "plain values" },
      corrupt: (trace) =>
        trace.map((o) => ({ ...o, value: { ...(o.value as Seen), title: 1 } })),
    },
  ],
});

// ---------------------------------------------------------------------------
// Stored description
// ---------------------------------------------------------------------------

type Way = "create" | "update" | "create file" | "update file" | "heading";

interface BodyHistory {
  way: Way;
  body: string[];
}

oracleProperty({
  id: "markdown-stored-description",
  owns: [
    "src/core/tickets.ts#validateBody",
    "src/core/tickets.ts#createFromMarkdown",
    "src/core/markdown.ts#parseCreate",
  ],
  law: {
    statement:
      "For every description, however it was written, kb stores it with LF line endings and no trailing newlines, and otherwise unchanged.",
    authority: "RFC-0002 section 5, line endings and trailing newlines.",
    limits: "Descriptions near the 64 KiB limit are not generated.",
  },
  histories: {
    arbitrary: fc.record<BodyHistory>({
      way: fc.constantFrom<Way[]>(
        "create",
        "update",
        "create file",
        "update file",
        "heading",
      ),
      body: pieces(BODY_TOKENS),
    }),
    runs: 60,
    fixedSeeds: [12],
    states: ["ends in a line break", "holds a carriage return"],
    constructed: [
      ...(
        ["create", "update", "create file", "update file", "heading"] as const
      ).flatMap((way) => [
        {
          name: `${way}: final line breaks`,
          enters: ["ends in a line break"],
          build: (h: BodyHistory): BodyHistory => ({
            way,
            body: [...h.body.slice(0, 5), "a", "\n"],
          }),
        },
        {
          name: `${way}: Windows line endings`,
          enters: ["holds a carriage return"],
          build: (h: BodyHistory): BodyHistory => ({
            way,
            body: [...h.body.slice(0, 4), "a", "\r\n", "a"],
          }),
        },
      ]),
    ],
    fixed: [
      { name: "one word", history: { way: "create", body: ["a"] } },
      { name: "nothing", history: { way: "update", body: [] } },
    ],
  },
  resolve: (h) => ({ way: h.way, body: h.body.join("") }),
  model: (p) => stored(p.body),
  reached: (p) => [
    ...(/[\r\n]$/.test(p.body) ? ["ends in a line break"] : []),
    ...(p.body.includes("\r") ? ["holds a carriage return"] : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const { body } = p;
        const file = `---\ntitle: T\n---\n${body}`;
        let returned: Seen & { readonly id: string };
        if (p.way === "create")
          returned = yield* tickets.create({ title: "T", body });
        else if (p.way === "create file")
          returned = (yield* tickets.createFromMarkdown({ text: file })).ticket;
        else if (p.way === "heading")
          returned = (yield* tickets.createFromMarkdown({
            text: `# T\n${body}`,
          })).ticket;
        else {
          const { id } = yield* tickets.create({ title: "T", body: "old" });
          returned =
            p.way === "update"
              ? yield* tickets.update({ id, body })
              : (yield* tickets.updateFromMarkdown({ id, text: file })).ticket;
        }
        observe("returned", returned.body);
        observe("stored", (yield* getTicket(returned.id)).body);
      }),
    ),
  check: (_p, trace, body) =>
    noCrash("stored description", trace) ??
    differs("returned", "stored description", seen(trace, "returned"), body) ??
    differs("stored", "stored description", seen(trace, "stored"), body) ??
    pass,
  calibrations: [
    {
      name: "a final line break is kept",
      law: "stored description",
      history: { fixed: "one word" },
      corrupt: (trace) =>
        trace.map((o) => ({ ...o, value: `${String(o.value)}\n` })),
    },
  ],
});

// ---------------------------------------------------------------------------
// No lost edits
// ---------------------------------------------------------------------------

type Edit = "title" | "body" | "tags";

interface StaleHistory {
  edits: Edit[];
  bom: boolean;
  spaces: number;
  crlf: boolean;
}

oracleProperty({
  id: "markdown-no-lost-edits",
  owns: [
    "src/core/tickets.ts#updateFromMarkdownInTx",
    "src/core/tickets.ts#updateFromMarkdown",
  ],
  law: {
    statement:
      "For every export whose ticket has since had its title, description or tags changed, an unforced import fails with ticket_changed and writes nothing, also when the file has a byte-order mark, a space after the opening ---, or CRLF line endings.",
    authority:
      'README, Features: "It refuses to overwrite a change someone else made while you were editing"; RFC-0002 section 5, Update, on rev.',
    limits: "A forced import, and a file with no rev, are not checked here.",
  },
  histories: {
    arbitrary: fc.record<StaleHistory>({
      edits: fc.array(fc.constantFrom<Edit[]>("title", "body", "tags"), {
        minLength: 1,
        maxLength: 3,
      }),
      bom: fc.boolean(),
      spaces: fc.integer({ min: 0, max: 2 }),
      crlf: fc.boolean(),
    }),
    runs: 40,
    fixedSeeds: [13],
    states: ["byte-order mark", "space after the opening line", "CRLF"],
    constructed: [
      {
        name: "saved with a byte-order mark",
        enters: ["byte-order mark"],
        build: (h): StaleHistory => ({ ...h, bom: true, spaces: 0 }),
      },
      {
        name: "saved with a space after ---",
        enters: ["space after the opening line"],
        build: (h): StaleHistory => ({ ...h, bom: false, spaces: 1 }),
      },
      {
        name: "saved with Windows line endings",
        enters: ["CRLF"],
        build: (h): StaleHistory => ({ ...h, crlf: true }),
      },
    ],
    fixed: [
      {
        name: "saved as exported",
        history: { edits: ["title"], bom: false, spaces: 0, crlf: false },
      },
    ],
  },
  model: (p) => {
    const edited = (edit: Edit) => p.edits.lastIndexOf(edit);
    const tags = p.edits.flatMap((e, i) => (e === "tags" ? [`t${i}`] : []));
    const ticket: Seen = {
      title: edited("title") < 0 ? "Old" : `Title ${edited("title")}`,
      body: edited("body") < 0 ? "old" : `body ${edited("body")}`,
      tags: tags.sort(),
      links: [],
      column: "backlog",
      archived: false,
      rev: 1 + p.edits.length,
      created: T0,
      updated: T0,
    };
    return {
      failure: {
        code: "ticket_changed",
        expected_rev: 1,
        current_rev: ticket.rev,
      },
      ticket,
    };
  },
  reached: (p) => [
    ...(p.bom ? ["byte-order mark"] : []),
    ...(p.spaces > 0 ? ["space after the opening line"] : []),
    ...(p.crlf ? ["CRLF"] : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const { id } = yield* tickets.create({ title: "Old", body: "old" });
        const mine = `${yield* tickets.export({ id })}my edit\n`;
        for (const [i, edit] of p.edits.entries())
          yield* tickets.update({
            id,
            ...(edit === "title" ? { title: `Title ${i}` } : {}),
            ...(edit === "body" ? { body: `body ${i}` } : {}),
            ...(edit === "tags" ? { tags_add: [`t${i}`] } : {}),
          });
        yield* at(T1);
        const opened = mine.replace("---", `---${" ".repeat(p.spaces)}`);
        const text = `${p.bom ? "\ufeff" : ""}${p.crlf ? opened.replaceAll("\n", "\r\n") : opened}`;
        observe("import", yield* importAs("update", id, text));
        observe("stored", yield* getTicket(id));
      }),
    ),
  check: (_p, trace, expected) =>
    noCrash("no lost edits", trace) ??
    differs(
      "import",
      "no lost edits",
      seen(trace, "import"),
      expected.failure,
    ) ??
    differs(
      "stored",
      "no lost edits",
      seen(trace, "stored"),
      expected.ticket,
    ) ??
    pass,
  calibrations: [
    {
      name: "the newer description is overwritten",
      law: "no lost edits",
      history: { fixed: "saved as exported" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "stored"
            ? { ...o, value: { ...(o.value as Seen), body: "my edit" } }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Hints
// ---------------------------------------------------------------------------

type Style = "plain" | "single" | "double";
type Via = "create" | "update";

interface HintHistory {
  via: Via;
  title: string[];
  style: Style;
  column: number;
  tags: string[];
  links: string[];
  /** The ignored `created` and `updated` values. */
  stamp: string;
  /** One hint per line of the file, in order; null for none. */
  hints: Array<string | null>;
  gap: number;
}

const HINTS = [
  "",
  " hint",
  "hint",
  " one of: [a, b]",
  " it's",
  ' "x"',
  " # again",
  " ]",
  " }",
];
const HINTED = 10;

const styleArb = fc.constantFrom<Style[]>("plain", "single", "double");
const viaArb = fc.constantFrom<Via[]>("create", "update");

/** YAML reads such a title as itself without quotes. */
const plainSafe = (title: string) =>
  /^[a-zA-Zé]/.test(title) &&
  title === title.trim() &&
  !title.includes(" #") &&
  !title.includes(": ") &&
  !title.endsWith(":");

const quote = (value: string, style: Style): string => {
  if (style === "single") return `'${value.replaceAll("'", "''")}'`;
  return style === "double" ? JSON.stringify(value) : value;
};

oracleProperty({
  id: "markdown-hints",
  owns: ["src/core/markdown.ts", "src/core/yaml-lines.ts"],
  law: {
    statement:
      "For every value in the frontmatter, adding ` # hint` after it does not change what is read. A # inside quotes, or with no space before it, is part of the value.",
    authority:
      "RFC-0002 section 5, the format; YAML 1.2 section 6.6: a comment starts with # after white space.",
    limits:
      "A tab before #, and list styles the documented format does not use, are not generated.",
  },
  histories: {
    arbitrary: fc.record<HintHistory>({
      via: viaArb,
      title: fc.array(
        fc.constantFrom(...TITLE_TOKENS.filter((t) => !/[\n\r\t]/.test(t))),
        { maxLength: 6 },
      ),
      style: styleArb,
      column: fc.integer({ min: 0, max: 4 }),
      tags: tagsArb,
      links: linksArb,
      stamp: fc.constantFrom(T0, "", "x"),
      hints: fc.array(fc.oneof(fc.constant(null), fc.constantFrom(...HINTS)), {
        minLength: HINTED,
        maxLength: HINTED,
      }),
      gap: fc.integer({ min: 1, max: 6 }),
    }),
    runs: 60,
    fixedSeeds: [14],
    states: ["plain title", "quoted title", "hash in the title", "every line"],
    constructed: [
      ...(["plain", "single", "double"] as const).map((style) => ({
        name: `a hint after a ${style} title`,
        enters: [style === "plain" ? "plain title" : "quoted title"],
        build: (h: HintHistory): HintHistory => ({
          ...h,
          title: ["Fix", " ", "a"],
          style,
          hints: h.hints.map((x, i) => (i === 2 ? " it's" : x)),
        }),
      })),
      ...(["plain", "single", "double"] as const).map((style) => ({
        name: `a hash inside a ${style} title`,
        enters: ["hash in the title"],
        build: (h: HintHistory): HintHistory => ({
          ...h,
          title: style === "plain" ? ["a", "#", "1"] : ["a", " #", "'", '"'],
          style,
        }),
      })),
      {
        name: "a hint on every line",
        enters: ["every line"],
        build: (h): HintHistory => ({
          ...h,
          tags: ["auth", "bug"],
          links: ["blocks>1", "blocks<2"],
          hints: h.hints.map(() => " one of: [a, b]"),
        }),
      },
      {
        name: "a hint after empty lists",
        enters: ["every line"],
        build: (h): HintHistory => ({
          ...h,
          tags: [],
          links: [],
          stamp: "",
          hints: h.hints.map(() => " ]"),
        }),
      },
    ],
    fixed: [
      {
        name: "no hints",
        history: {
          via: "create",
          title: ["a"],
          style: "plain",
          column: 1,
          tags: ["auth"],
          links: ["blocks>1"],
          stamp: T0,
          hints: Array<null>(HINTED).fill(null),
          gap: 1,
        },
      },
    ],
  },
  resolve: (h) => {
    const title = legalTitle(h.title);
    // A plain title that YAML would change is written in quotes instead.
    const style: Style =
      h.style === "plain" && !plainSafe(title) ? "single" : h.style;
    return { ...h, title, style };
  },
  // The intended values. An update of a ticket that already sits in the file's
  // column with the file's links changes its title, description and tags once.
  model: (p) => {
    const ticket: Seen = {
      title: p.title,
      body: "Body",
      tags: [...p.tags].sort(),
      links: p.links.map(linkOf).sort(byLink),
      column: COLUMNS[p.column] ?? "",
      archived: false,
      rev: p.via === "create" ? 1 : 2,
      created: p.via === "create" ? T1 : T0,
      updated: T1,
    };
    return { ticket, warnings: [] as string[] };
  },
  reached: (p) => [
    ...(p.hints[2] === null
      ? []
      : [p.style === "plain" ? "plain title" : "quoted title"]),
    ...(p.title.includes("#") ? ["hash in the title"] : []),
    ...(p.hints.every((x) => x !== null) ? ["every line"] : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        yield* neighbours;
        const links = p.links.map(linkOf);
        const column = COLUMNS[p.column] ?? "";
        if (p.via === "update")
          yield* (yield* Tickets).create({
            title: "Before",
            body: "before",
            tags: ["before"],
            column,
            links,
          });
        yield* at(T1);
        const hint = (i: number) => {
          const text = p.hints[i];
          return text == null ? "" : `${" ".repeat(p.gap)}#${text}`;
        };
        // `title` has its own style. The other values take the same one.
        const q = (value: string) => quote(value, p.style);
        const text = [
          "---",
          `id: ${q(SUBJECT)}${hint(0)}`,
          `rev: 1${hint(1)}`,
          `title: ${q(p.title)}${hint(2)}`,
          `column: ${q(column)}${hint(3)}`,
          `tags: [${p.tags.map(q).join(", ")}]${hint(4)}`,
          `links:${links.length === 0 ? " []" : ""}${hint(5)}`,
          ...links.map(
            (l) => `  - { type: ${q(l.type)}, to: ${q(l.to)} }${hint(6)}`,
          ),
          `archived: false${hint(7)}`,
          `created: ${q(p.stamp)}${hint(8)}`,
          `updated: ${q(p.stamp)}${hint(9)}`,
          "---",
          "Body",
        ].join("\n");
        observe("import", yield* importAs(p.via, SUBJECT, text));
      }),
    ),
  check: (_p, trace, expected) =>
    noCrash("hints", trace) ??
    differs("import", "hints", seen(trace, "import"), expected) ??
    pass,
  calibrations: [
    {
      name: "the hint joins the title",
      law: "hints",
      history: { fixed: "no hints" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as { ticket: Seen; warnings: string[] };
          const title = `${value.ticket.title} # hint`;
          return {
            ...o,
            value: { ...value, ticket: { ...value.ticket, title } },
          };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Template
// ---------------------------------------------------------------------------

type RelTypes = "default" | "custom" | "symmetric" | "none";

interface TemplateHistory {
  /** Whether the board is named, and whether the store holds another one. */
  boards: "one" | "one, named" | "two, named";
  first: boolean;
  last: boolean;
  /** Take the last column and link type that the template lists. */
  pick: boolean;
  relTypes: RelTypes;
  column: boolean;
  tags: string[] | null;
  links: boolean;
  title: string;
}

// The names a link of each board may use, from the relationship types it has.
const TYPE_NAMES: Record<RelTypes, readonly string[]> = {
  default: ["blocks", "is-blocked-by"],
  custom: ["needs", "needed-by"],
  symmetric: ["relates"],
  none: [],
};

oracleProperty({
  id: "markdown-template",
  owns: ["src/core/markdown.ts#template", "src/core/tickets.ts#template"],
  law: {
    statement:
      "For every board and every choice of optional lines, the template with a title filled in and those lines uncommented creates a ticket with exactly those values, when the example link's ticket exists. A board with no relationship types gets no link lines.",
    authority:
      "RFC-0002 section 5, Template, with a board. Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-22: a board with no relationship types gets no link lines.",
    limits:
      "The template without a board holds placeholders, so markdown-template-no-board covers it.",
  },
  histories: {
    arbitrary: fc.record<TemplateHistory>({
      boards: fc.constantFrom<TemplateHistory["boards"][]>(
        "one",
        "one, named",
        "two, named",
      ),
      first: fc.boolean(),
      last: fc.boolean(),
      pick: fc.boolean(),
      relTypes: fc.constantFrom<RelTypes[]>(
        "default",
        "custom",
        "symmetric",
        "none",
      ),
      column: fc.boolean(),
      tags: fc.option(tagsArb, { nil: null }),
      links: fc.boolean(),
      title: fc.constantFrom("Fix login", "T", "Ship it"),
    }),
    runs: 40,
    fixedSeeds: [15],
    states: [
      "column",
      "tags",
      "links",
      "own column first",
      "own types",
      "picked from the lists",
      "another board",
      "no types",
    ],
    constructed: [
      {
        name: "the column line",
        enters: ["column"],
        build: (h): TemplateHistory => ({ ...h, column: true }),
      },
      {
        name: "the tags line as printed",
        enters: ["tags"],
        build: (h): TemplateHistory => ({ ...h, tags: [] }),
      },
      {
        name: "the links lines",
        enters: ["links"],
        build: (h): TemplateHistory => ({
          ...h,
          relTypes: "default",
          links: true,
        }),
      },
      {
        name: "every line on a board of its own shape",
        enters: ["column", "tags", "links", "own column first", "own types"],
        build: (h): TemplateHistory => ({
          ...h,
          first: true,
          relTypes: "custom",
          column: true,
          tags: ["auth", "bug"],
          links: true,
        }),
      },
      {
        name: "the last column and type listed, beside another board",
        enters: ["picked from the lists", "another board", "links"],
        build: (h): TemplateHistory => ({
          ...h,
          boards: "two, named",
          last: true,
          relTypes: "custom",
          pick: true,
          column: true,
          links: true,
        }),
      },
      {
        name: "a type that is its own inverse",
        enters: ["links", "own types"],
        build: (h): TemplateHistory => ({
          ...h,
          relTypes: "symmetric",
          links: true,
        }),
      },
      {
        name: "a board with no types",
        enters: ["no types"],
        build: (h): TemplateHistory => ({ ...h, relTypes: "none" }),
      },
    ],
    fixed: [
      {
        name: "only a title",
        history: {
          boards: "one",
          first: false,
          last: false,
          pick: false,
          relTypes: "default",
          column: false,
          tags: null,
          links: false,
          title: "T",
        },
      },
    ],
  },
  resolve: (h) => ({ ...h, links: h.links && h.relTypes !== "none" }),
  model: (p) => ({
    ticket: {
      title: p.title,
      body: "Describe the work here.",
      tags: [...(p.tags ?? [])].sort(),
      column:
        p.pick && p.column
          ? p.last
            ? "qa-two"
            : "done"
          : p.first
            ? "ideas"
            : "backlog",
      archived: false,
      rev: 1,
      created: T1,
      updated: T1,
    },
    linkTypes: p.pick
      ? TYPE_NAMES[p.relTypes].slice(-1)
      : p.relTypes === "default"
        ? ["is-blocked-by"] // the example of RFC-0002 section 5
        : TYPE_NAMES[p.relTypes],
  }),
  reached: (p) => [
    ...(p.column ? ["column"] : []),
    ...(p.tags ? ["tags"] : []),
    ...(p.links ? ["links"] : []),
    ...(p.first ? ["own column first"] : []),
    ...(p.pick ? ["picked from the lists"] : []),
    ...(p.relTypes === "none" ? ["no types"] : []),
    ...(p.boards === "two, named" ? ["another board"] : []),
    ...(p.relTypes === "custom" || p.relTypes === "symmetric"
      ? ["own types"]
      : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        yield* tickets.create({ title: "One" });
        if (p.first) yield* boards.addColumn({ name: "Ideas", position: 0 });
        if (p.last) yield* boards.addColumn({ name: "QA Two" });
        const board = p.boards === "one" ? undefined : BOARD;
        if (p.relTypes !== "default")
          yield* boards.removeRelType({ id: "blocks" });
        if (p.relTypes === "custom")
          yield* boards.addRelType({ id: "needs", inverse: "needed-by" });
        if (p.relTypes === "symmetric")
          yield* boards.addRelType({ id: "relates", inverse: "relates" });
        if (p.boards === "two, named") yield* boards.create({ name: "Else" });
        yield* at(T1);
        const lines = (yield* tickets.template(
          board === undefined ? {} : { board },
        )).split("\n");
        // The template lists the columns after "one of:", the types after "types:".
        const last = (label: string) =>
          lines
            .find((line) => line.includes(label))
            ?.split(label)[1]
            ?.split(",")
            .at(-1)
            ?.trim() ?? "";
        observe(
          "link lines",
          lines.filter((line) => /links:|type:/.test(line)).length,
        );
        const text = lines
          .map((line) => {
            if (line === "title:") return `title: ${p.title}`;
            if (p.column && line.startsWith("# column:"))
              return p.pick
                ? line
                    .slice(2)
                    .replace(/^column: \S+/, `column: ${last("one of:")}`)
                : line.slice(2);
            if (p.tags && line.startsWith("# tags:"))
              return line.slice(2).replace("[]", `[${p.tags.join(", ")}]`);
            if (p.links && line.startsWith("# links:")) return line.slice(2);
            if (p.links && line.startsWith("#   - "))
              return p.pick
                ? line
                    .slice(1)
                    .replace(/type: [^,]+/, `type: ${last("types:")}`)
                : line.slice(1);
            return line;
          })
          .join("\n");
        observe("import", yield* importAs("create", "", text, board));
      }),
    ),
  check: (p, trace, expected) => {
    const actual = seen(trace, "import") as { ticket?: Seen } | undefined;
    const link = actual?.ticket?.links[0];
    // The template may show any type the board has, so any of them is accepted.
    const type =
      link !== undefined && expected.linkTypes.includes(link.type)
        ? link.type
        : `one of ${expected.linkTypes.join(", ")}`;
    return (
      noCrash("template", trace) ??
      differs(
        "link lines",
        "template",
        seen(trace, "link lines"),
        p.relTypes === "none" ? 0 : 2,
      ) ??
      differs("import", "template", actual, {
        ticket: {
          ...expected.ticket,
          links: p.links ? [{ type, to: `${BOARD}-1` }] : [],
        },
        warnings: [],
      }) ??
      pass
    );
  },
  calibrations: [
    {
      name: "the ticket lands in another column",
      law: "template",
      history: { fixed: "only a title" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "import") return o;
          const value = o.value as { ticket: Seen };
          return {
            ...o,
            value: { ...value, ticket: { ...value.ticket, column: "done" } },
          };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Rejected files
// ---------------------------------------------------------------------------

// Each broken piece of frontmatter, and which of its lines cannot be read.
const BROKEN: Record<string, { lines: readonly string[]; bad: number }> = {
  "open single quote": { lines: ["created: 'x"], bad: 0 },
  "open double quote": { lines: ['created: "x'], bad: 0 },
  "lone single quote": { lines: ["created: '"], bad: 0 },
  "text after a quote": { lines: ["created: 'a'b'"], bad: 0 },
  "unknown key with an open quote": { lines: ["futurekey: 'x"], bad: 0 },
  "a word with no colon": { lines: ["titlex"], bad: 0 },
  "a line that starts with a colon": { lines: [": x"], bad: 0 },
  "one quote in a tag": { lines: ["tags: [it's]"], bad: 0 },
  "a quote alone": { lines: ["futurekey: '"], bad: 0 },
  "a missing item between tags": { lines: ["tags: [auth, , bug]"], bad: 0 },
  "a link type with an open quote": {
    lines: ["links:", "  - { type: 'blocks, to: OB1-1 }"],
    bad: 1,
  },
  "title twice": { lines: ["title: Again"], bad: 0 },
  "the same title twice": { lines: ["title: After"], bad: 0 },
  "tags twice": { lines: ["tags: [auth, bug]", "tags: []"], bad: 1 },
  "links twice": {
    lines: ["links:", "  - { type: blocks, to: OB1-1 }", "links: []"],
    bad: 2,
  },
  "unknown key twice": { lines: ["futurekey: 1", "futurekey: 2"], bad: 1 },
  "a link with two targets": {
    lines: ["links:", "  - { type: blocks, to: OB1-1, to: OB1-2 }"],
    bad: 1,
  },
  "one tag per line": { lines: ["tags:", "  - auth"], bad: 0 },
  "bad escape": { lines: ['created: "\\q"'], bad: 0 },
  "tags is a word": { lines: ["tags: auth"], bad: 0 },
  "tags left open": { lines: ["tags: [a, b"], bad: 0 },
  "tags with a hole": { lines: ["tags: [a, , b]"], bad: 0 },
  "open quote in tags": { lines: ["tags: [a, 'b]"], bad: 0 },
  "links is a word": { lines: ["links: blocks"], bad: 0 },
  "link without to": { lines: ["links:", "  - { type: blocks }"], bad: 1 },
  "link without type": { lines: ["links:", "  - { to: OB1-1 }"], bad: 1 },
  "link is a word": { lines: ["links:", "  - blocks"], bad: 1 },
  "link left open": { lines: ["links:", "  - { type: blocks"], bad: 1 },
  "link part without a colon": { lines: ["links:", "  - { blocks }"], bad: 1 },
  "link line without a dash": { lines: ["links:", "  type: blocks"], bad: 1 },
  "link after a tab": { lines: ["links:", "\t- { type: blocks }"], bad: 1 },
  "tags opened only": { lines: ["tags: [auth, bugs"], bad: 0 },
  "tags closed only": { lines: ["tags: auth]"], bad: 0 },
  "link opened only": {
    lines: ["links:", "  - { type: blocks, to: OB1-12"],
    bad: 1,
  },
  "link closed only": {
    lines: ["links:", "  - type: blocks, to: OB1-1 }"],
    bad: 1,
  },
  "link without braces": {
    lines: ["links:", "  - x type: blocks, to: OB1-1 y"],
    bad: 1,
  },
  "link with a loose word": {
    lines: ["links:", "  - { type: blocks, to: OB1-1, x y }"],
    bad: 1,
  },
  "link with a bad key": {
    lines: ["links:", "  - { type: blocks, to: OB1-1, x y: z }"],
    bad: 1,
  },
  "a link under an empty list": {
    lines: ["links: []", "  - { type: blocks, to: OB1-1 }"],
    bad: 1,
  },
  "empty link": { lines: ["links:", "  - {}"], bad: 1 },
  "good link after a tab": {
    lines: ["links:", "\t- { type: blocks, to: OB1-1 }"],
    bad: 1,
  },
  "good link without a dash": {
    lines: ["links:", "  xx{ type: blocks, to: OB1-1 }"],
    bad: 1,
  },
  "a list": { lines: ["- a"], bad: 0 },
  "a tab": { lines: ["\tcolumn: todo"], bad: 0 },
  "an indented key": { lines: ["  column: todo"], bad: 0 },
  "no colon": { lines: ["column todo"], bad: 0 },
  "a bad key": { lines: ["my key: x"], bad: 0 },
  "rev is a word": { lines: ["rev: x"], bad: 0 },
  "archived is a word": { lines: ["archived: maybe"], bad: 0 },
};
const NEVER_CLOSED = "never closed";
const KINDS = [...Object.keys(BROKEN), NEVER_CLOSED];

interface BrokenHistory {
  via: Via;
  before: string[];
  kind: string;
  after: string[];
  crlf: boolean;
}

// Each line at most once: a repeated key is itself a broken file.
const goodLines = fc.uniqueArray(
  fc.constantFrom("", "# note", `updated: ${T0}`, "column: backlog"),
  { maxLength: 3 },
);

oracleProperty({
  id: "markdown-rejected-files",
  owns: ["src/core/markdown.ts", "src/core/yaml-lines.ts"],
  law: {
    statement:
      "For every file that can't be parsed, import fails with invalid_input and the line number, and writes nothing.",
    authority:
      "RFC-0002 section 5, files that cannot be parsed; TC-MD-021 gives the last line for a file that is never closed. Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-22: refuse a file with a repeated key, and keep refusing tags written one per line.",
    limits:
      "The wording of the message is free. A final newline after a file that is never closed is not generated.",
  },
  histories: {
    arbitrary: fc.record<BrokenHistory>({
      via: viaArb,
      before: goodLines,
      kind: fc.constantFrom(...KINDS),
      after: goodLines,
      crlf: fc.boolean(),
    }),
    runs: 60,
    fixedSeeds: [16],
    states: KINDS,
    constructed: KINDS.map((kind) => ({
      name: kind,
      enters: [kind],
      build: (h: BrokenHistory): BrokenHistory => ({ ...h, kind }),
    })),
    bases: 2,
    fixed: [
      {
        name: "TC-MD-021",
        history: {
          via: "update",
          before: [],
          kind: "tags is a word",
          after: [],
          crlf: false,
        },
      },
    ],
  },
  // Line 1 is `---` and line 2 the title.
  // Both the message and the `line` field name the line.
  model: (p) => {
    const line =
      p.kind === NEVER_CLOSED
        ? 2 + p.before.length + p.after.length + 1
        : 2 + p.before.length + 1 + (BROKEN[p.kind]?.bad ?? 0);
    return {
      failure: { code: "invalid_input", line, field: line },
      tickets: ["Before", null],
    };
  },
  reached: (p) => [p.kind],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const { id } = yield* tickets.create({ title: "Before", body: "b" });
        yield* at(T1);
        const text = [
          "---",
          "title: After",
          ...p.before,
          ...(BROKEN[p.kind]?.lines ?? []),
          ...p.after,
          ...(p.kind === NEVER_CLOSED ? [] : ["---"]),
          "Body",
        ].join(p.crlf ? "\r\n" : "\n");
        observe("import", yield* importAs(p.via, id, text));
        const second = yield* Effect.exit(getTicket(`${BOARD}-2`));
        observe("stored", [
          (yield* getTicket(id)).title,
          Exit.isSuccess(second) ? second.value.title : null,
        ]);
      }),
    ),
  check: (_p, trace, expected) =>
    noCrash("rejected files", trace) ??
    differs(
      "import",
      "rejected files",
      seen(trace, "import"),
      expected.failure,
    ) ??
    differs(
      "stored",
      "rejected files",
      seen(trace, "stored"),
      expected.tickets,
    ) ??
    pass,
  calibrations: [
    {
      name: "the failure names the next line",
      law: "rejected files",
      history: { fixed: "TC-MD-021" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "import"
            ? { ...o, value: { code: "invalid_input", line: 4, field: 4 } }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

const UNKNOWN = ["futurekey", "priority"];

/** The keys a warning names. Its wording is free. */
const warned = (warning: string): string[] =>
  ["column", "links", "archived", ...UNKNOWN].filter((key) =>
    new RegExp(`\\b${key}\\b`).test(warning),
  );

interface UpdateHistory {
  /** Without frontmatter, the whole file is the description. */
  front: boolean;
  id: "own" | "lowercase" | "other" | null;
  rev: "current" | "old" | null;
  force: boolean;
  title: string | null;
  tags: string[] | null;
  body: string;
  column: string | null;
  links: "same" | "other" | "more" | "none" | null;
  archived: boolean | null;
  unknown: string[];
  /** A comment and an empty line before each link. */
  spaced: boolean;
}

const LINKS_IN_FILE = {
  same: [{ type: "blocks", to: `${BOARD}-1` }],
  other: [{ type: "blocks", to: `${BOARD}-2` }],
  more: [
    { type: "blocks", to: `${BOARD}-2` },
    { type: "blocks", to: `${BOARD}-1` },
  ],
  none: [],
};

const QUIET: UpdateHistory = {
  front: true,
  id: null,
  rev: null,
  force: false,
  title: null,
  tags: null,
  body: "old",
  column: null,
  links: null,
  archived: null,
  unknown: [],
  spaced: false,
};

const updateCase = (
  name: string,
  enters: string,
  change: Partial<UpdateHistory>,
) => ({
  name,
  enters: [enters],
  build: (): UpdateHistory => ({ ...QUIET, ...change }),
});

oracleProperty({
  id: "markdown-update",
  owns: [
    "src/core/tickets.ts#updateFromMarkdownInTx",
    "src/core/tickets.ts#updateFromMarkdown",
    "src/core/markdown.ts#parse",
  ],
  law: {
    statement:
      "For every file that parses, update replaces the description, and the title and tags when present. A different id is refused, and a forced update skips the revision check. Differing column, links or archived values, and unknown keys, only give a warning.",
    authority:
      'RFC-0002 section 5, Update and Unknown keys; section 4, Revisions; TC-MD-013: "one warning each".',
    limits:
      "The wording of a warning is free. When both the id and the revision are wrong, either failure is accepted.",
  },
  histories: {
    arbitrary: fc.record<UpdateHistory>({
      front: fc.boolean(),
      id: fc.constantFrom<UpdateHistory["id"][]>(
        "own",
        "lowercase",
        "other",
        null,
      ),
      rev: fc.constantFrom<UpdateHistory["rev"][]>("current", "old", null),
      force: fc.boolean(),
      title: fc.constantFrom("Old", "New", null),
      tags: fc.option(
        fc.uniqueArray(fc.constantFrom("keep", "add"), { maxLength: 2 }),
        { nil: null },
      ),
      body: fc.constantFrom("old", "new", "", "# not a title"),
      column: fc.constantFrom("todo", "done", "nowhere", null),
      links: fc.constantFrom<UpdateHistory["links"][]>(
        "same",
        "other",
        "more",
        "none",
        null,
      ),
      archived: fc.constantFrom(true, false, null),
      unknown: fc.uniqueArray(fc.constantFrom(...UNKNOWN), { maxLength: 2 }),
      spaced: fc.boolean(),
    }),
    runs: 80,
    fixedSeeds: [18],
    states: ["refused", "forced", "warned", "changed", "unchanged"],
    constructed: [
      updateCase("another ticket's id", "refused", { id: "other" }),
      updateCase("another ticket's id, forced", "refused", {
        id: "other",
        force: true,
      }),
      updateCase("an old revision", "refused", { rev: "old", body: "new" }),
      updateCase("an old revision, forced", "forced", {
        rev: "old",
        force: true,
        body: "new",
      }),
      updateCase("its own id in lowercase", "unchanged", { id: "lowercase" }),
      updateCase("another column", "warned", { column: "done" }),
      updateCase("other links", "warned", { links: "other" }),
      updateCase("more links", "warned", { links: "more" }),
      updateCase("no links", "warned", { links: "none" }),
      updateCase("archived", "warned", { archived: true }),
      updateCase("two unknown keys", "warned", { unknown: UNKNOWN }),
      updateCase("the same values", "unchanged", {
        title: "Old",
        tags: ["keep"],
        column: "todo",
        links: "same",
        archived: false,
      }),
      updateCase("the same links, spaced out", "unchanged", {
        links: "same",
        spaced: true,
      }),
      updateCase("a new title", "changed", { title: "New" }),
      updateCase("one tag for another", "changed", { tags: ["add"] }),
      updateCase("no tags", "changed", { tags: [] }),
      updateCase("a new description", "changed", { body: "new" }),
      updateCase("no frontmatter", "changed", { front: false, body: "new" }),
    ],
    bases: 1,
    fixed: [{ name: "an empty frontmatter", history: QUIET }],
  },
  // Without frontmatter there are no keys to read.
  resolve: (h) => (h.front ? h : { ...QUIET, front: false, body: h.body }),
  model: (p) => {
    const old: Seen = {
      title: "Old",
      body: "old",
      tags: ["keep"],
      links: LINKS_IN_FILE.same,
      column: "todo",
      archived: false,
      rev: 1,
      created: T0,
      updated: T0,
    };
    const failures = [
      ...(p.id === "other" ? ["invalid_input"] : []),
      ...(p.rev === "old" && !p.force ? ["ticket_changed"] : []),
    ];
    const next: Seen = {
      ...old,
      title: p.title ?? old.title,
      tags: p.tags === null ? old.tags : [...p.tags].sort(),
      body: p.body,
    };
    const changed =
      next.title !== old.title ||
      next.body !== old.body ||
      next.tags.join() !== old.tags.join();
    const ticket = changed ? { ...next, rev: 2, updated: T1 } : old;
    const warnings = [
      ...(p.column !== null && p.column !== "todo" ? ["column"] : []),
      ...(p.links !== null && p.links !== "same" ? ["links"] : []),
      ...(p.archived ? ["archived"] : []),
      ...p.unknown,
    ].sort();
    return failures.length > 0
      ? { failures, warnings: [], stored: old, changed: false }
      : { failures, warnings, stored: ticket, changed };
  },
  reached: (p, _trace, expected) => [
    ...(expected.failures.length > 0
      ? ["refused"]
      : [expected.changed ? "changed" : "unchanged"]),
    ...(expected.warnings.length > 0 ? ["warned"] : []),
    ...(p.rev === "old" && p.force ? ["forced"] : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        yield* neighbours;
        const tickets = yield* Tickets;
        const { id } = yield* tickets.create({
          title: "Old",
          body: "old",
          tags: ["keep"],
          column: "todo",
          links: LINKS_IN_FILE.same,
        });
        yield* at(T1);
        const ids = { own: id, lowercase: id.toLowerCase(), other: "OB1-1" };
        const text = p.front
          ? [
              "---",
              ...(p.id === null ? [] : [`id: ${ids[p.id]}`]),
              ...(p.rev === null ? [] : [`rev: ${p.rev === "old" ? 9 : 1}`]),
              ...(p.title === null ? [] : [`title: ${p.title}`]),
              ...(p.column === null ? [] : [`column: ${p.column}`]),
              ...(p.tags === null ? [] : [`tags: [${p.tags.join(", ")}]`]),
              ...(p.links === null
                ? []
                : [
                    `links:${p.links === "none" ? " []" : ""}`,
                    ...LINKS_IN_FILE[p.links].flatMap((l) => [
                      ...(p.spaced ? ["# note", ""] : []),
                      `  - { type: ${l.type}, to: ${l.to} }`,
                    ]),
                  ]),
              ...(p.archived === null ? [] : [`archived: ${p.archived}`]),
              ...p.unknown.map((key) => `${key}: 1`),
              "---",
              p.body,
            ].join("\n")
          : p.body;
        const exit = yield* Effect.exit(
          tickets.updateFromMarkdown({ id, text, force: p.force }),
        );
        if (Exit.isSuccess(exit)) {
          observe("failure", null);
          observe("returned", see(exit.value.ticket));
          // One entry per warning, so a missing or doubled warning shows.
          observe("warnings", exit.value.warnings.map(warned).sort());
        } else {
          const error = Cause.squash(exit.cause) as { code?: string } | null;
          observe("failure", error?.code ?? `unexpected: ${String(error)}`);
        }
        observe("stored", yield* getTicket(id));
      }),
    ),
  check: (_p, trace, expected) => {
    const law = "update";
    const failure = seen(trace, "failure");
    const crash = noCrash(law, trace);
    if (crash) return crash;
    if (expected.failures.length > 0)
      return (
        differs(
          "failure",
          law,
          failure,
          expected.failures.find((code) => code === failure) ??
            expected.failures[0],
        ) ??
        differs("stored", law, seen(trace, "stored"), expected.stored) ??
        pass
      );
    return (
      differs("failure", law, failure, null) ??
      differs("returned", law, seen(trace, "returned"), expected.stored) ??
      differs(
        "warnings",
        law,
        seen(trace, "warnings"),
        expected.warnings.map((key) => [key]),
      ) ??
      differs("stored", law, seen(trace, "stored"), expected.stored) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a warning is lost",
      law: "update",
      history: { constructed: "another column" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "warnings" ? { ...o, value: [] } : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

const LIMIT = 64 * 1024;

interface CreateHistory {
  via: "fields" | "file" | "heading" | "update";
  /** What stands where the title goes: null for no title at all. */
  title: string | null;
  /** Bytes of the description, relative to the limit; null for a short one. */
  over: number | null;
  wide: boolean;
  newline: boolean;
  unknown: string[];
}

oracleProperty({
  id: "markdown-create",
  owns: [
    "src/core/markdown.ts#parseCreate",
    "src/core/tickets.ts#createFromMarkdown",
    "src/core/tickets.ts#validateBody",
  ],
  law: {
    statement:
      "For every file, create needs a title and warns about unknown keys. A description over 64 KiB is refused.",
    authority: "RFC-0002 section 5, Create, Limits and Unknown keys.",
    limits: "The wording of the failure and of the warnings is free.",
  },
  histories: {
    arbitrary: fc.record<CreateHistory>({
      via: fc.constantFrom<CreateHistory["via"][]>(
        "fields",
        "file",
        "heading",
        "update",
      ),
      title: fc.constantFrom("T", "Ship it", "", " ", null),
      over: fc.constantFrom(-1, 0, 1, null),
      wide: fc.boolean(),
      newline: fc.boolean(),
      unknown: fc.uniqueArray(fc.constantFrom(...UNKNOWN), { maxLength: 2 }),
    }),
    runs: 40,
    fixedSeeds: [19],
    states: ["no title", "at the limit", "over the limit", "unknown key"],
    constructed: [
      ...(["file", "heading"] as const).flatMap((via) =>
        [null, "", " "].map((title) => ({
          name: `${via} with title ${JSON.stringify(title)}`,
          enters: ["no title"],
          build: (h: CreateHistory): CreateHistory => ({
            ...h,
            via,
            title,
            over: null,
          }),
        })),
      ),
      ...(["fields", "file", "heading", "update"] as const).flatMap((via) =>
        [0, 1].map((over) => ({
          name: `${via}, ${over} bytes over the limit`,
          enters: [over > 0 ? "over the limit" : "at the limit"],
          build: (h: CreateHistory): CreateHistory => ({
            ...h,
            via,
            title: "T",
            over,
          }),
        })),
      ),
      {
        name: "unknown keys",
        enters: ["unknown key"],
        build: (h): CreateHistory => ({
          ...h,
          via: "file",
          title: "T",
          over: null,
          unknown: UNKNOWN,
        }),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "a title and a word",
        history: {
          via: "file",
          title: "T",
          over: null,
          wide: false,
          newline: false,
          unknown: [],
        },
      },
    ],
  },
  // The laws for `create` and `update` with fields say nothing about titles here.
  resolve: (h) => {
    const files = h.via === "file" || h.via === "heading";
    const size = h.over === null ? 3 : LIMIT + h.over;
    // "é" takes two bytes, so a count of characters would allow too much.
    const body = h.wide
      ? "é".repeat(Math.floor(size / 2)) + "a".repeat(size % 2)
      : "a".repeat(size);
    return {
      via: h.via,
      title: files ? h.title : "T",
      body,
      tail: h.newline ? "\n" : "",
      over: h.over ?? -1,
      unknown: h.via === "file" ? h.unknown : [],
    };
  },
  model: (p) => {
    const refused =
      p.title === null || p.title.trim() === "" || p.over > 0
        ? "invalid_input"
        : null;
    return {
      failure: refused,
      parsed:
        p.via === "fields" || p.via === "update"
          ? undefined
          : p.title?.trim()
            ? p.title
            : null,
      ticket: refused === null ? [p.title, p.body.length] : null,
      warnings: refused === null ? p.unknown.map((key) => [key]).sort() : null,
      // An update that is refused leaves the ticket it was for.
      count: p.via === "update" || refused === null ? 1 : 0,
    };
  },
  reached: (p) => [
    ...(p.title === null || p.title.trim() === "" ? ["no title"] : []),
    ...(p.over === 0 ? ["at the limit"] : []),
    ...(p.over > 0 ? ["over the limit"] : []),
    ...(p.unknown.length > 0 ? ["unknown key"] : []),
  ],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const body = p.body + p.tail;
        const title = p.title ?? "";
        const heading = p.title === null ? "text" : `# ${title}`;
        const front = [
          "---",
          ...(p.title === null ? [] : [`title: ${title}`]),
          ...p.unknown.map((key) => `${key}: 1`),
          "---",
          body,
        ].join("\n");
        const text = p.via === "file" ? front : `${heading}\n${body}`;
        // The parser itself owes the title, before the ticket code looks at it.
        if (p.via === "file" || p.via === "heading") {
          const parsed = yield* Effect.exit(Markdown.parseCreate(text));
          observe("parsed", Exit.isSuccess(parsed) ? parsed.value.title : null);
        }
        if (p.via === "update") yield* tickets.create({ title, body: "old" });
        const run: Run<{ ticket: Seen; warnings: readonly string[] }> =
          p.via === "file" || p.via === "heading"
            ? tickets.createFromMarkdown({
                text,
              })
            : Effect.map(
                p.via === "fields"
                  ? tickets.create({ title, body })
                  : tickets.update({ id: `${BOARD}-1`, body }),
                (ticket) => ({ ticket, warnings: [] }),
              );
        const exit = yield* Effect.exit(run);
        if (Exit.isSuccess(exit)) {
          const { ticket, warnings } = exit.value;
          observe("failure", null);
          observe("ticket", [ticket.title, ticket.body.length]);
          observe("warnings", warnings.map(warned).sort());
        } else {
          const error = Cause.squash(exit.cause) as { code?: string } | null;
          observe("failure", error?.code ?? `unexpected: ${String(error)}`);
          observe("ticket", null);
          observe("warnings", null);
        }
        const first = yield* Effect.exit(getTicket(`${BOARD}-1`));
        observe("count", Exit.isSuccess(first) ? 1 : 0);
      }),
    ),
  check: (_p, trace, expected) =>
    noCrash("create", trace) ??
    differs("parsed", "create", seen(trace, "parsed"), expected.parsed) ??
    differs("failure", "create", seen(trace, "failure"), expected.failure) ??
    differs("ticket", "create", seen(trace, "ticket"), expected.ticket) ??
    differs("warnings", "create", seen(trace, "warnings"), expected.warnings) ??
    differs("count", "create", seen(trace, "count"), expected.count) ??
    pass,
  calibrations: [
    {
      name: "the title is lost",
      law: "create",
      history: { fixed: "a title and a word" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "ticket" ? { ...o, value: ["", 3] } : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Template without a board
// ---------------------------------------------------------------------------

oracleProperty({
  id: "markdown-template-no-board",
  owns: ["src/core/markdown.ts#template", "src/core/tickets.ts#template"],
  law: {
    statement:
      "Without a board, the template's examples are placeholders with the default types, and it creates a ticket once a title is added.",
    authority:
      "RFC-0002 section 5, Template, without a board; section 9, the markdown tests.",
    limits:
      "No board applies because the store holds two and none is named. A store with no board at all is not generated.",
  },
  histories: {
    arbitrary: fc.record({ title: fc.constantFrom("Fix login", "T") }),
    runs: 5,
    fixedSeeds: [20],
    states: [],
    constructed: [],
    bases: 1,
    fixed: [{ name: "a title", history: { title: "T" } }],
  },
  resolve: (h) => h,
  model: (p) => ({
    column: "<column id>",
    columns: "<column id>",
    link: "<BOARD ID>-1",
    types: ["blocks", "is-blocked-by"],
    created: [p.title, "Describe the work here.", "backlog"],
  }),
  reached: () => [],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        yield* (yield* Boards).create({ name: "Else" });
        const tickets = yield* Tickets;
        const text = yield* tickets.template({});
        const find = (pattern: RegExp) => pattern.exec(text)?.[1]?.trim();
        observe("column", find(/^# column: (.*?) *#/m));
        observe("columns", find(/one of: (.*)$/m));
        observe(
          "types",
          find(/types: (.*)$/m)
            ?.split(", ")
            .sort(),
        );
        observe("example type", find(/type: ([^,]*),/));
        observe("link", find(/to: (.*) \}$/m));
        const { ticket } = yield* tickets.createFromMarkdown({
          text: text.replace("title:", `title: ${p.title}`),
          board: BOARD,
        });
        observe("created", [ticket.title, ticket.body, ticket.column]);
      }),
    ),
  check: (_p, trace, expected) => {
    const law = "template without a board";
    const type = seen(trace, "example type");
    return (
      noCrash(law, trace) ??
      differs("column", law, seen(trace, "column"), expected.column) ??
      differs("columns", law, seen(trace, "columns"), expected.columns) ??
      differs("types", law, seen(trace, "types"), expected.types) ??
      // Either default type may be the example.
      differs(
        "example type",
        law,
        type,
        expected.types.find((t) => t === type) ?? "a default type",
      ) ??
      differs("link", law, seen(trace, "link"), expected.link) ??
      differs("created", law, seen(trace, "created"), expected.created) ??
      pass
    );
  },
  calibrations: [
    {
      name: "the link names a real board",
      law: "template without a board",
      history: { fixed: "a title" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "link" ? { ...o, value: "OB1-1" } : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Plain titles
// ---------------------------------------------------------------------------

oracleProperty({
  id: "markdown-plain-title",
  owns: ["src/core/markdown.ts#write"],
  law: {
    statement:
      "A title made only of ordinary words is exported without quotes.",
    authority: "RFC-0002 section 5, when a title is quoted.",
    limits:
      "Ordinary words hold letters, digits, and an apostrophe or hyphen inside the word. Quotes around other titles that YAML would keep are not rejected.",
  },
  histories: {
    // The first word is never a number, so no title is only a number or `true`.
    arbitrary: fc.record({
      first: fc.constantFrom("Fix", "login", "don't", "re-run", "é", "x1"),
      rest: fc.array(
        fc.constantFrom(
          "login",
          "the",
          "2",
          "true",
          "null",
          "don't",
          "re-run",
          "1e3",
        ),
        { maxLength: 4 },
      ),
    }),
    runs: 30,
    fixedSeeds: [21],
    states: [],
    constructed: [],
    bases: 1,
    fixed: [
      { name: "the RFC's title", history: { first: "Fix", rest: ["login"] } },
    ],
  },
  resolve: (h) => ({ title: [h.first, ...h.rest].join(" ") }),
  model: (p) => `title: ${p.title}`,
  reached: () => [],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const { id } = yield* tickets.create({ title: p.title });
        const text = yield* tickets.export({ id });
        observe(
          "line",
          text.split("\n").find((line) => line.startsWith("title:")),
        );
      }),
    ),
  check: (_p, trace, line) =>
    noCrash("plain titles", trace) ??
    differs("line", "plain titles", seen(trace, "line"), line) ??
    pass,
  calibrations: [
    {
      name: "the title is quoted",
      law: "plain titles",
      history: { fixed: "the RFC's title" },
      corrupt: (trace) =>
        trace.map((o) => ({ ...o, value: "title: 'Fix login'" })),
    },
  ],
});

// ---------------------------------------------------------------------------
// Input that isn't text
// ---------------------------------------------------------------------------

const NON_TEXT: Record<string, unknown> = {
  "a number": 42,
  null: null,
  true: true,
  "a list": ["text"],
  "an object": { text: "text" },
};
const TEXT_INPUTS = [
  "create",
  "update",
  "createFromMarkdown",
  "updateFromMarkdown",
] as const;

oracleProperty({
  id: "markdown-non-text",
  owns: [
    "src/core/tickets.ts#validateBody",
    "src/core/tickets.ts#createFromMarkdown",
    "src/core/tickets.ts#updateFromMarkdownInTx",
  ],
  law: {
    statement:
      "A file or a description that isn't text is refused with invalid_input, and nothing is written.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-22: input that isn't text is refused with invalid_input and nothing is written.",
    limits:
      "The CLI and MCP refuse such input before it reaches this code. A missing description is allowed, so undefined is left out.",
  },
  histories: {
    arbitrary: fc.record({
      via: fc.constantFrom(...TEXT_INPUTS),
      value: fc.constantFrom(...Object.keys(NON_TEXT)),
    }),
    runs: 20,
    fixedSeeds: [22],
    states: [...TEXT_INPUTS],
    constructed: TEXT_INPUTS.map((via) => ({
      name: via,
      enters: [via],
      build: (h: { value: string }) => ({ ...h, via }),
    })),
    bases: 1,
    fixed: [
      {
        name: "a number as a file",
        history: { via: "createFromMarkdown", value: "a number" },
      },
    ],
  },
  resolve: (h) => h,
  model: () => ({ failure: "invalid_input", stored: ["Before", "b", 1, 1] }),
  reached: (p) => [p.via],
  driver: (p, observe) =>
    drive(
      observe,
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const { id } = yield* tickets.create({ title: "Before", body: "b" });
        // The types forbid this value, so the call has to step around them.
        const value = NON_TEXT[p.value] as string;
        const calls: Record<(typeof TEXT_INPUTS)[number], Run<unknown>> = {
          create: tickets.create({ title: "T", body: value }),
          update: tickets.update({ id, body: value }),
          createFromMarkdown: tickets.createFromMarkdown({ text: value }),
          updateFromMarkdown: tickets.updateFromMarkdown({ id, text: value }),
        };
        const exit = yield* Effect.exit(calls[p.via]);
        const error = Exit.isSuccess(exit)
          ? null
          : (Cause.squash(exit.cause) as {
              code?: string;
              message?: string;
            } | null);
        // A message with a hole in it, such as "line undefined", explains nothing.
        const explained = !error?.message?.includes("undefined");
        observe(
          "failure",
          Exit.isSuccess(exit)
            ? null
            : (explained && error?.code) || String(error),
        );
        const ticket = yield* getTicket(id);
        const second = yield* Effect.exit(getTicket(`${BOARD}-2`));
        observe("stored", [
          ticket.title,
          ticket.body,
          ticket.rev,
          Exit.isSuccess(second) ? 2 : 1,
        ]);
      }),
    ),
  check: (_p, trace, expected) =>
    noCrash("input that isn't text", trace) ??
    differs(
      "failure",
      "input that isn't text",
      seen(trace, "failure"),
      expected.failure,
    ) ??
    differs(
      "stored",
      "input that isn't text",
      seen(trace, "stored"),
      expected.stored,
    ) ??
    pass,
  calibrations: [
    {
      name: "the ticket is overwritten",
      law: "input that isn't text",
      history: { fixed: "a number as a file" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "stored"
            ? { ...o, value: ["Before", "42", 2, 1] }
            : o,
        ),
    },
  ],
});
