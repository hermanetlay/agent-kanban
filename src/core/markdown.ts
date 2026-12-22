import { Effect, Option } from "effect";
import { InvalidInput } from "./errors.ts";

// Pure markdown view <-> text conversion (RFC-0002 section 5, FR12a to FR12e).

export interface MarkdownLink {
  readonly type: string;
  readonly to: string;
}

export interface MarkdownView {
  readonly id: string;
  readonly rev: number;
  readonly title: string;
  readonly column: string;
  readonly tags: readonly string[];
  readonly links: readonly MarkdownLink[];
  readonly archived: boolean;
  readonly created: string;
  readonly updated: string;
  readonly body: string;
}

export interface ParsedMarkdown {
  readonly id?: string;
  readonly rev?: number;
  readonly title?: string;
  readonly column?: string;
  readonly tags?: string[];
  readonly links?: MarkdownLink[];
  readonly archived?: boolean;
  readonly created?: string;
  readonly updated?: string;
  readonly body: string;
  /** Warnings for ignored keys. */
  readonly warnings: string[];
}

export interface CreateMarkdownInput {
  readonly title: string;
  readonly body: string;
  readonly column?: string;
  readonly tags?: string[];
  readonly links?: MarkdownLink[];
  readonly warnings: string[];
}

/** The board details the template needs. */
export interface TemplateBoard {
  readonly id: string;
  /** Column IDs in board order. The first one is the default column. */
  readonly columns: readonly string[];
  /** Relationship type names, inverses included. */
  readonly relTypes: readonly string[];
}

const fail: (line: number, detail: string) => never = (line, detail) => {
  throw new InvalidInput({
    message: `Markdown parse error on line ${line}: ${detail}`,
    line,
  });
};

/** The stored form of a description: LF line endings, no trailing newlines (RFC-0002 §5). */
export const normalizeBody = (body: string): string =>
  body.replace(/\r\n?/g, "\n").replace(/\n+$/, "");

/** A file's lines. Some editors start a file with a byte-order mark, which is not content. */
const fileLines = (text: string): string[] =>
  text.replace(/^\ufeff/, "").split(/\r\n|\r|\n/);

/** An editor may leave spaces after the opening `---`. */
const opensFrontmatter = (lines: readonly string[]): boolean =>
  /^--- *$/.test(lines[0] ?? "");

/** The text with every quoted part replaced by `x`, so that only YAML's own marks are left. */
const maskQuoted = (text: string): string =>
  text.replace(/'(?:[^']|'')*'|"(?:[^"\\]|\\.)*"/g, (quoted) =>
    "x".repeat(quoted.length),
  );

/**
 * The value without the comment (` # ...`) that may follow it. In quotes a `#`
 * is text; in a plain value a quote is only a character, so `it's # x` is `it's`.
 */
const withoutComment = (raw: string): string => {
  const s = raw.trim();
  const comment = (/^['"[{]/.test(s) ? maskQuoted(s) : s).search(/(?:^| )#/);
  return comment < 0 ? s : s.slice(0, comment).trimEnd();
};

const parseScalar = (raw: string, line: number): string => {
  const s = raw.trim();
  if (s.startsWith("'")) {
    // A single-quoted YAML scalar escapes a quote by doubling it.
    if (!/^'(?:[^']|'')*'$/.test(s)) fail(line, "unclosed quote");
    return s.slice(1, -1).replaceAll("''", "'");
  }
  if (s.startsWith('"')) {
    try {
      return JSON.parse(s) as string;
    } catch {
      fail(line, "unclosed quote or invalid double-quoted text");
    }
  }
  return s;
};

const splitFlowItems = (inner: string, line: number): string[] => {
  const masked = maskQuoted(inner);
  if (/['"]/.test(masked)) fail(line, "unclosed quote");
  let start = 0;
  return masked.split(",").map((item) => {
    const text = inner.slice(start, start + item.length);
    start += item.length + 1;
    return text;
  });
};

const parseFlowList = (raw: string, line: number): string[] => {
  if (!raw.startsWith("[") || !raw.endsWith("]"))
    fail(line, "value must be a list");
  const inner = raw.slice(1, -1).trim();
  if (inner === "") return [];
  return splitFlowItems(inner, line).map((item) => {
    if (item.trim() === "") fail(line, "empty list item");
    return parseScalar(item, line);
  });
};

/** Splits `key: value`. A repeated key is refused, because one value would be lost. */
const parseEntry = (
  text: string,
  line: number,
  seen: Set<string>,
): [string, string] => {
  const colon = text.indexOf(":");
  const key = text.slice(0, Math.max(colon, 0)).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) fail(line, "expected key: value");
  if (seen.has(key)) fail(line, `the key "${key}" is repeated`);
  seen.add(key);
  return [key, text.slice(colon + 1)];
};

const parseFlowMap = (raw: string, line: number): Record<string, string> => {
  if (!raw.startsWith("{") || !raw.endsWith("}"))
    fail(line, "expected a { type, to } mapping");
  const seen = new Set<string>();
  return Object.fromEntries(
    splitFlowItems(raw.slice(1, -1), line).map((item) => {
      const [key, value] = parseEntry(item, line, seen);
      return [key, parseScalar(value, line)];
    }),
  );
};

const parseFrontmatter = (lines: string[], closing: number): ParsedMarkdown => {
  const fields: {
    id?: string;
    rev?: number;
    title?: string;
    column?: string;
    tags?: string[];
    links?: MarkdownLink[];
    archived?: boolean;
    created?: string;
    updated?: string;
  } = {};
  const seen = new Set<string>();
  const warnings: string[] = [];
  const body = normalizeBody(lines.slice(closing + 1).join("\n"));

  let i = 1;
  while (i < closing) {
    const lineNo = i + 1;
    const line = lines[i] as string;
    // The template keeps its examples commented out.
    if (line.trim() === "" || line.startsWith("#")) {
      i++;
      continue;
    }
    if (/^[ \t]/.test(line)) fail(lineNo, "unexpected indentation");
    const [key, value] = parseEntry(line, lineNo, seen);
    const rest = withoutComment(value);
    switch (key) {
      case "id":
        fields.id = parseScalar(rest, lineNo);
        break;
      case "rev": {
        const s = parseScalar(rest, lineNo);
        if (!/^\d+$/.test(s)) fail(lineNo, "rev must be a number");
        fields.rev = Number(s);
        break;
      }
      case "title":
        fields.title = parseScalar(rest, lineNo);
        break;
      case "column":
        fields.column = parseScalar(rest, lineNo);
        break;
      case "tags":
        fields.tags = parseFlowList(rest, lineNo);
        break;
      case "archived": {
        const s = parseScalar(rest, lineNo);
        if (s !== "true" && s !== "false")
          fail(lineNo, "archived must be true or false");
        fields.archived = s === "true";
        break;
      }
      case "created":
        fields.created = parseScalar(rest, lineNo);
        break;
      case "updated":
        fields.updated = parseScalar(rest, lineNo);
        break;
      case "links": {
        if (rest !== "" && rest !== "[]") fail(lineNo, "links must be a list");
        const links: MarkdownLink[] = [];
        fields.links = links;
        // The entries are the indented lines that follow.
        while (rest === "") {
          const entry = lines[i + 1] as string;
          const skipped = entry.trim() === "" || entry.startsWith("#");
          if (!skipped && !entry.startsWith(" ")) break;
          i++;
          if (skipped) continue;
          const item = entry.trim();
          if (!item.startsWith("- ")) fail(i + 1, "expected a list entry");
          const { type, to } = parseFlowMap(
            withoutComment(item.slice(2)),
            i + 1,
          );
          if (!type || !to) fail(i + 1, "a link needs both type and to");
          links.push({ type, to });
        }
        break;
      }
      default:
        warnings.push(`Ignored unknown key "${key}" on line ${lineNo}.`);
        // Still make sure an obviously broken scalar fails on this line.
        parseScalar(rest, lineNo);
        break;
    }
    i++;
  }

  return { ...fields, body, warnings };
};

const parseText = (text: string): ParsedMarkdown => {
  const lines = fileLines(text);
  if (!opensFrontmatter(lines))
    return { body: normalizeBody(lines.join("\n")), warnings: [] };
  const closing = lines.indexOf("---", 1);
  if (closing === -1) fail(lines.length, "missing closing --- line");
  return parseFrontmatter(lines, closing);
};

/** Runs a parser. The only error it throws is the one from `fail`. */
const attempt = <A>(run: () => A): Effect.Effect<A, InvalidInput> =>
  Effect.try({ try: run, catch: (err) => err as InvalidInput });

/** Text that plain YAML would read as something else (RFC-0002 §5). */
const CHANGED_BY_YAML = [
  /^\s|\s$|\t/,
  // A mark that starts a structure, a quote or a comment.
  /^[-?:,[\]{}#&*!|>'"%@`]|: |:$| #/,
  /^(true|false|null|~|yes|no|on|off)$/i,
  // Numbers: 12, 1.5, 1e3, 0x1F, 0o17, .inf and .nan.
  /^[+-]?((\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?|0x[\da-f]+|0o[0-7]+|\.inf|\.nan)$/i,
];

/** Double quotes can escape a line break, so a title always stays on its line. */
const formatText = (title: string): string => {
  if (/[\n\r]/.test(title)) return JSON.stringify(title);
  return CHANGED_BY_YAML.some((pattern) => pattern.test(title))
    ? `'${title.replaceAll("'", "''")}'`
    : title;
};

/** Writes a full ticket view as the markdown format (RFC-0002 §5). */
export const write = (view: MarkdownView): string => {
  const { tags, links } = view;
  const lines = [
    "---",
    `id: ${view.id}`,
    `rev: ${view.rev}`,
    `title: ${formatText(view.title)}`,
    `column: ${formatText(view.column)}`,
    // A tag, a column or a link type can be named `1` or `true`.
    tags.length === 0
      ? "tags: []"
      : `tags: [${tags.map(formatText).join(", ")}]`,
  ];
  if (links.length === 0) {
    lines.push("links: []");
  } else {
    lines.push("links:");
    for (const link of links)
      lines.push(`  - { type: ${formatText(link.type)}, to: ${link.to} }`);
  }
  lines.push(
    `archived: ${view.archived}`,
    `created: ${view.created}`,
    `updated: ${view.updated}`,
    "---",
  );
  const body = normalizeBody(view.body);
  return body === ""
    ? `${lines.join("\n")}\n`
    : `${lines.join("\n")}\n${body}\n`;
};

/** Parses a markdown ticket file (front matter plus body). */
export const parse = (
  text: string,
): Effect.Effect<ParsedMarkdown, InvalidInput> =>
  attempt(() => parseText(text));

/** Parses text for creating a ticket: front matter, or a leading `# Title` line. */
export const parseCreate = (
  text: string,
): Effect.Effect<CreateMarkdownInput, InvalidInput> =>
  attempt(() => {
    const parsed = parseText(text);
    const lines = parsed.body.split("\n");
    const { title, ...rest } = opensFrontmatter(fileLines(text))
      ? parsed
      : {
          title: /^#\s+(.*)$/s.exec(lines[0] ?? "")?.[1],
          body: lines.slice(1).join("\n"),
          warnings: [],
        };
    if (!title?.trim())
      fail(1, "a new ticket needs a title key or a # Title line");
    return { ...rest, title };
  });

const DEFAULT_RELTYPES = ["blocks", "is-blocked-by"];

/** The markdown template (RFC-0002 §5). Without a board it holds placeholders. */
export const template = (input: {
  readonly board: Option.Option<TemplateBoard>;
}): string => {
  const { id, columns, relTypes } = Option.getOrElse(input.board, () => ({
    id: "<BOARD ID>",
    columns: ["<column id>"],
    relTypes: DEFAULT_RELTYPES,
  }));
  const exampleType = relTypes.includes("is-blocked-by")
    ? "is-blocked-by"
    : relTypes[0];
  return [
    "---",
    "title:",
    `# column: ${columns[0]}      # one of: ${columns.join(", ")}`,
    "# tags: []             # lowercase labels, for example [auth, bug]",
    // A board with no relationship types has no link that could work.
    ...(exampleType === undefined
      ? []
      : [
          `# links:               # types: ${relTypes.join(", ")}`,
          `#   - { type: ${exampleType}, to: ${id}-1 }`,
        ]),
    "---",
    "Describe the work here.",
    "",
  ].join("\n");
};

/** Pure markdown view <-> text conversion (RFC-0002 §5). */
export const Markdown = { parse, parseCreate, write, template };
