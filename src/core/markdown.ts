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
  /** Every top-level key seen in the frontmatter, in file order. */
  readonly keys: string[];
  /** Keys the format does not know, in file order. */
  readonly unknownKeys: string[];
  /** Warnings for ignored keys. */
  readonly warnings: string[];
}

export interface CreateMarkdownInput {
  readonly title: string;
  readonly body: string;
  readonly column?: string;
  readonly tags?: string[];
  readonly links?: MarkdownLink[];
  readonly unknownKeys: string[];
  readonly warnings: string[];
}

export interface TemplateBoardColumn {
  readonly id: string;
  readonly name?: string;
}

/** The board details the template needs. Columns and relationship types are flexible. */
export interface TemplateBoard {
  readonly id?: string;
  readonly columns?: ReadonlyArray<string | TemplateBoardColumn>;
  readonly defaultColumn?: string;
  readonly relTypes?:
    | ReadonlyArray<string | { readonly id: string; readonly inverse?: string }>
    | ReadonlyArray<{ readonly id: string; readonly inverse: string }>;
  readonly reltypes?: ReadonlyArray<
    string | { readonly id: string; readonly inverse?: string }
  >;
}

class MarkdownError extends Error {
  constructor(
    readonly line: number,
    readonly detail: string,
  ) {
    super(detail);
  }
}

const fail = (line: number, detail: string): never => {
  throw new MarkdownError(line, detail);
};

const normalizeNewlines = (text: string): string =>
  text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

const parseScalar = (raw: string, line: number): string => {
  const s = raw.trim();
  if (s === "") return "";
  if (s.startsWith("'")) {
    if (s.length < 2 || !s.endsWith("'")) fail(line, "unclosed quote");
    // A single-quoted YAML scalar escapes a quote by doubling it.
    const inner = s.slice(1, -1);
    let out = "";
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === "'") {
        if (inner[i + 1] !== "'")
          fail(line, "unclosed quote or invalid single-quoted text");
        out += "'";
        i++;
      } else out += inner[i];
    }
    return out;
  }
  if (s.startsWith('"')) {
    if (s.length < 2 || !s.endsWith('"')) fail(line, "unclosed quote");
    try {
      return JSON.parse(s) as string;
    } catch {
      return fail(line, "invalid double-quoted text");
    }
  }
  return s;
};

const splitFlowItems = (inner: string, line: number): string[] => {
  const items: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i] as string;
    if (quote !== undefined) {
      current += c;
      if (c === quote) {
        if (quote === "'" && inner[i + 1] === "'") {
          current += inner[i + 1];
          i++;
        } else quote = undefined;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      current += c;
    } else if (c === ",") {
      items.push(current);
      current = "";
    } else current += c;
  }
  if (quote !== undefined) fail(line, "unclosed quote");
  items.push(current);
  return items;
};

const parseFlowList = (raw: string, line: number): string[] => {
  const s = raw.trim();
  if (!s.startsWith("[") || !s.endsWith("]"))
    fail(line, "value must be a list");
  const inner = s.slice(1, -1).trim();
  if (inner === "") return [];
  const items = splitFlowItems(inner, line);
  return items.map((item) => {
    const t = item.trim();
    if (t === "") return fail(line, "empty list item");
    return parseScalar(t, line);
  });
};

const parseFlowMap = (raw: string, line: number): Record<string, string> => {
  const s = raw.trim();
  if (!s.startsWith("{") || !s.endsWith("}"))
    fail(line, "expected a { type, to } mapping");
  const inner = s.slice(1, -1).trim();
  const out: Record<string, string> = {};
  if (inner === "") return out;
  for (const part of splitFlowItems(inner, line)) {
    const idx = part.indexOf(":");
    if (idx < 0) fail(line, "invalid mapping entry");
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key))
      fail(line, "invalid mapping key");
    out[key] = parseScalar(value, line);
  }
  return out;
};

const parseFrontmatter = (
  lines: string[],
  closing: number,
): { fields: ParsedMarkdown } => {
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
  const keys: string[] = [];
  const unknownKeys: string[] = [];
  const warnings: string[] = [];
  const body = lines
    .slice(closing + 1)
    .join("\n")
    .replace(/\n+$/, "");

  let i = 1;
  while (i < closing) {
    const lineNo = i + 1;
    const line = lines[i] as string;
    if (line.trim() === "") {
      i++;
      continue;
    }
    if (line.startsWith(" ")) {
      fail(lineNo, "unexpected indentation");
    }
    if (line.startsWith("\t")) fail(lineNo, "tab indentation");
    if (line.startsWith("#")) {
      // Comment line (the template keeps examples commented out).
      i++;
      continue;
    }
    if (line.startsWith("-")) fail(lineNo, "frontmatter must be a mapping");
    const colon = line.indexOf(":");
    if (colon < 0) fail(lineNo, "expected key: value");
    const key = line.slice(0, colon).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) fail(lineNo, "invalid key");
    const rest = line.slice(colon + 1);
    keys.push(key);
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
        const s = rest.trim();
        const links: MarkdownLink[] = [];
        if (s === "" || s === "[]") {
          fields.links = links;
          i++;
          // Consume the block list entries that follow, if any.
          if (s === "") {
            while (i < closing) {
              const entryLineRaw = lines[i] as string;
              if (entryLineRaw.trim() === "" || entryLineRaw.startsWith("#")) {
                i++;
                continue;
              }
              if (entryLineRaw.startsWith("\t")) fail(i + 1, "tab indentation");
              if (!entryLineRaw.startsWith(" ")) break;
              const entryLine = entryLineRaw.trim();
              const entryLineNo = i + 1;
              if (!entryLine.startsWith("- "))
                fail(entryLineNo, "expected a list entry");
              const map = parseFlowMap(entryLine.slice(2), entryLineNo);
              const type = map.type;
              const to = map.to;
              if (!type || !to)
                fail(entryLineNo, "a link needs both type and to");
              links.push({ type: type as string, to: to as string });
              i++;
            }
            fields.links = links;
          }
          continue;
        }
        fail(lineNo, "links must be a list");
        break;
      }
      default:
        unknownKeys.push(key);
        warnings.push(`Ignored unknown key "${key}" on line ${lineNo}.`);
        // Still make sure an obviously broken scalar fails on this line.
        parseScalar(rest, lineNo);
        break;
    }
    i++;
  }

  return {
    fields: {
      ...fields,
      body,
      keys,
      unknownKeys,
      warnings,
    },
  };
};

const parseText = (text: string): ParsedMarkdown => {
  const normalized = normalizeNewlines(text);
  const lines = normalized.split("\n");
  const startsFrontmatter =
    lines[0] === "---" && (lines.length > 1 || normalized === "---");
  if (!startsFrontmatter) {
    return {
      body: normalized.replace(/\n+$/, ""),
      keys: [],
      unknownKeys: [],
      warnings: [],
    };
  }
  if (lines[0] !== "---") {
    return {
      body: normalized.replace(/\n+$/, ""),
      keys: [],
      unknownKeys: [],
      warnings: [],
    };
  }
  let closing = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") {
      closing = i;
      break;
    }
  }
  if (closing < 0) fail(lines.length, "missing closing --- line");
  return parseFrontmatter(lines, closing).fields;
};

const toInvalidInput = (err: unknown): InvalidInput => {
  if (err instanceof MarkdownError) {
    return new InvalidInput({
      message: `Markdown parse error on line ${err.line}: ${err.detail}`,
      line: err.line,
    });
  }
  return new InvalidInput({
    message: `Markdown parse error: ${err instanceof Error ? err.message : String(err)}`,
  });
};

/** The text of a title that would round-trip through plain YAML without quotes. */
const needsQuoting = (title: string): boolean => {
  if (title === "") return true;
  if (/^\s|\s$/.test(title)) return true;
  if (/[\n\r\t]/.test(title)) return true;
  if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(title)) return true;
  if (title.includes(": ") || title.endsWith(":") || title.includes(" #"))
    return true;
  if (/^(true|false|null|~|yes|no|on|off)$/i.test(title)) return true;
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(title)) return true;
  return false;
};

const formatTitle = (title: string): string =>
  needsQuoting(title) ? `'${title.replaceAll("'", "''")}'` : title;

/** Writes a full ticket view as the markdown format (RFC-0002 §5). */
export const write = (view: MarkdownView): string => {
  const tags = view.tags ?? [];
  const links = view.links ?? [];
  const lines = [
    "---",
    `id: ${view.id}`,
    `rev: ${view.rev}`,
    `title: ${formatTitle(view.title ?? "")}`,
    `column: ${view.column ?? ""}`,
    // Tags and link targets are written unquoted: Tags enforces lowercase labels
    // (FR7) and link targets are ticket ids, so arbitrary strings are not safe here.
    tags.length === 0 ? "tags: []" : `tags: [${tags.join(", ")}]`,
  ];
  if (links.length === 0) {
    lines.push("links: []");
  } else {
    lines.push("links:");
    for (const link of links)
      lines.push(`  - { type: ${link.type}, to: ${link.to} }`);
  }
  lines.push(
    `archived: ${view.archived ? "true" : "false"}`,
    `created: ${view.created ?? ""}`,
    `updated: ${view.updated ?? ""}`,
    "---",
  );
  const body = (view.body ?? "").replace(/\r\n/g, "\n").replace(/\n+$/, "");
  return body === ""
    ? `${lines.join("\n")}\n`
    : `${lines.join("\n")}\n${body}\n`;
};

/** Parses a markdown ticket file (front matter plus body). */
export const parse = (
  text: string,
): Effect.Effect<ParsedMarkdown, InvalidInput, never> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(parseText(text));
    } catch (err) {
      return Effect.fail(toInvalidInput(err));
    }
  });

/** Parses text for creating a ticket: front matter, or a leading `# Title` line. */
export const parseCreate = (
  text: string,
): Effect.Effect<CreateMarkdownInput, InvalidInput, never> =>
  Effect.suspend(() => {
    try {
      const normalized = normalizeNewlines(text);
      const lines = normalized.split("\n");
      if (lines[0] === "---") {
        const parsed = parseText(normalized);
        const title = requireTitleIn(parsed.title);
        return Effect.succeed({
          title,
          body: parsed.body,
          ...(parsed.column !== undefined ? { column: parsed.column } : {}),
          ...(parsed.tags !== undefined ? { tags: parsed.tags } : {}),
          ...(parsed.links !== undefined ? { links: parsed.links } : {}),
          unknownKeys: parsed.unknownKeys,
          warnings: parsed.warnings,
        });
      }
      const first = lines[0] ?? "";
      const match = /^#\s+(.*)$/.exec(first);
      if (!match || (match[1] ?? "").trim() === "") {
        return Effect.fail(
          new InvalidInput({
            message:
              "Markdown create needs a title: add a title key or a # Title line.",
            line: 1,
          }),
        );
      }
      const body = lines.slice(1).join("\n").replace(/\n+$/, "");
      return Effect.succeed({
        title: (match[1] ?? "").trim(),
        body,
        unknownKeys: [],
        warnings: [],
      });
    } catch (err) {
      if (err instanceof MarkdownError) {
        if (/title/i.test(err.detail)) {
          return Effect.fail(
            new InvalidInput({
              message: `Markdown create needs a title (line ${err.line}).`,
              line: err.line,
            }),
          );
        }
      }
      return Effect.fail(toInvalidInput(err));
    }
  });

const requireTitleIn = (title: string | undefined): string => {
  if (title === undefined || title.trim() === "")
    throw new MarkdownError(1, "a markdown ticket needs a title");
  return title;
};

const DEFAULT_COLUMNS = [
  "backlog",
  "todo",
  "in-progress",
  "review",
  "done",
] as const;
const DEFAULT_RELTYPES = ["blocks", "is-blocked-by"] as const;

const columnIds = (board: TemplateBoard | undefined): string[] => {
  if (!board?.columns) return [...DEFAULT_COLUMNS];
  const ids = board.columns
    .map((c) => (typeof c === "string" ? c : c.id))
    .filter((c): c is string => typeof c === "string" && c.length > 0);
  return ids.length > 0 ? ids : [...DEFAULT_COLUMNS];
};

const reltypeNames = (board: TemplateBoard | undefined): string[] => {
  const source = board?.relTypes ?? board?.reltypes;
  if (!source || source.length === 0) return [...DEFAULT_RELTYPES];
  const names: string[] = [];
  for (const entry of source) {
    if (typeof entry === "string") {
      if (!names.includes(entry)) names.push(entry);
      continue;
    }
    if (typeof entry.id === "string" && !names.includes(entry.id))
      names.push(entry.id);
    if (
      typeof entry.inverse === "string" &&
      entry.inverse !== entry.id &&
      !names.includes(entry.inverse)
    )
      names.push(entry.inverse);
  }
  return names.length > 0 ? names : [...DEFAULT_RELTYPES];
};

/** The markdown template (RFC-0002 §5). */
export const template = (input: {
  readonly board: Option.Option<TemplateBoard>;
}): string => {
  const board = Option.isSome(input.board) ? input.board.value : undefined;
  const hasBoard = board !== undefined;
  const columns = columnIds(board);
  const defaultColumn = board?.defaultColumn ?? columns[0] ?? "backlog";
  const types = reltypeNames(board);
  const exampleType = types.includes("is-blocked-by")
    ? "is-blocked-by"
    : (types[0] ?? "blocks");
  const columnValue = hasBoard ? defaultColumn : "<column id>";
  const columnList = hasBoard ? columns.join(", ") : "<column id>";
  const linkTo =
    hasBoard && typeof board?.id === "string" && board.id.length > 0
      ? `${board.id}-1`
      : "<BOARD ID>-1";
  return [
    "---",
    "title:",
    `# column: ${columnValue}      # one of: ${columnList}`,
    "# tags: []             # lowercase labels, for example [auth, bug]",
    `# links:               # types: ${types.join(", ")}`,
    `#   - { type: ${exampleType}, to: ${linkTo} }`,
    "---",
    "Describe the work here.",
    "",
  ].join("\n");
};

/** Pure markdown view <-> text conversion (RFC-0002 §5). */
export const Markdown = { parse, parseCreate, write, template };
