// The small part of YAML that markdown files and the config file share:
// lines of `key: value`, with quotes and comments.

/** What is wrong with a file, and on which line. */
export class LineError extends Error {
  constructor(
    readonly line: number,
    readonly detail: string,
  ) {
    super(detail);
  }
}

export const fail: (line: number, detail: string) => never = (line, detail) => {
  throw new LineError(line, detail);
};

/** A file's lines. Some editors start a file with a byte-order mark, which is not content. */
export const fileLines = (text: string): string[] =>
  text.replace(/^\ufeff/, "").split(/\r\n|\r|\n/);

/** The text with every quoted part replaced by `x`, so that only YAML's own marks are left. */
export const maskQuoted = (text: string): string =>
  text.replace(/'(?:[^']|'')*'|"(?:[^"\\]|\\.)*"/g, (quoted) =>
    "x".repeat(quoted.length),
  );

/**
 * The value without the comment (` # ...`) that may follow it. In quotes a `#`
 * is text; in a plain value a quote is only a character, so `it's # x` is `it's`.
 */
export const withoutComment = (raw: string): string => {
  const s = raw.trim();
  const comment = (/^['"[{]/.test(s) ? maskQuoted(s) : s).search(/(?:^| )#/);
  return comment < 0 ? s : s.slice(0, comment).trimEnd();
};

export const parseScalar = (raw: string, line: number): string => {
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

/** Splits `key: value`. A repeated key is refused, because one value would be lost. */
export const parseEntry = (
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
