// The config file with the defaults for new boards (FR5, RFC-0002 §2).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { InvalidInput } from "./errors.ts";
import { columnIdFromName } from "./ids.ts";
import {
  fail,
  fileLines,
  LineError,
  parseEntry,
  parseScalar,
  withoutComment,
} from "./yaml-lines.ts";

export interface BoardConfig {
  /** Empty when the file names none: the board then gets the default columns. */
  readonly columns: readonly {
    readonly id: string;
    readonly name: string;
    readonly auto_release: boolean;
  }[];
  readonly stale_threshold_minutes?: number;
}

const configPath = (): string => {
  const home = process.env.HOME || homedir();
  const base = process.env.XDG_CONFIG_HOME || join(home, ".config");
  return join(base, "kb", "config.yaml");
};

/** Plain text that YAML reads as something other than text. */
const NEEDS_QUOTES = /^[[\]{},&*!|>%@`]|^[-?:](?: |$)|:(?: |$)/;

const parseText = (raw: string, line: number): string => {
  const value = withoutComment(raw);
  if (!/^['"]/.test(value) && NEEDS_QUOTES.test(value))
    fail(line, "this text needs quotes around it");
  return parseScalar(value, line).trim();
};

const parseConfig = (
  text: string,
  warn: (message: string) => void,
): BoardConfig => {
  const lines = fileLines(text);
  const seen = new Set<string>();
  const columns: { id: string; name: string; auto_release: boolean }[] = [];
  let minutes: number | undefined;
  let next = 0;

  /** The next line that says something, if it belongs to the key above it. */
  const nested = (): string | undefined => {
    while (/^\s*(#|$)/.test(lines[next] ?? "end")) next++;
    const line = lines[next];
    return line !== undefined && /^[\s-]/.test(line) ? line : undefined;
  };

  const unknown = (key: string, line: number) =>
    warn(`unknown config key "${key}" on line ${line}; ignored.`);

  const readColumns = (): void => {
    const [first] = /^ */.exec(nested() ?? "") as RegExpExecArray;
    for (let line = nested(); line !== undefined; line = nested()) {
      const start = next + 1;
      const [dash = "", space = ""] = /^( *-)( +|$)/.exec(line)?.slice(1) ?? [];
      if (dash.length !== first.length + 1)
        fail(start, "expected a list item that lines up with the first");
      const keys = new Set<string>();
      let name = "";
      let auto_release = false;
      // The keys of a column line up with its first key.
      let indent = line.length > dash.length ? dash.length + space.length : 0;
      let entry = line.slice(dash.length).trim();
      while (true) {
        const at = next + 1;
        if (entry !== "" && !entry.startsWith("#")) {
          const [key, value] = parseEntry(entry, at, keys);
          if (key === "name") name = parseText(value, at);
          else if (key === "auto_release") {
            const flag = parseText(value, at);
            if (flag !== "true" && flag !== "false")
              fail(at, "auto_release must be true or false");
            auto_release = flag === "true";
          } else unknown(key, at);
        }
        next++;
        const property = nested();
        if (property === undefined || /^ *-/.test(property)) break;
        const [spaces] = /^ */.exec(property) as RegExpExecArray;
        indent ||= Math.max(spaces.length, dash.length);
        if (spaces.length !== indent || /^\s/.test(property.slice(indent)))
          fail(next + 1, "expected a key that lines up with the first");
        entry = property.trim();
      }
      const id = columnIdFromName(name);
      if (id === "")
        fail(start, "a column needs a name with letters or digits");
      if (columns.some((c) => c.id === id))
        fail(start, `another column already has the ID "${id}"`);
      columns.push({ id, name, auto_release });
    }
  };

  while (true) {
    if (nested() !== undefined) fail(next + 1, "unexpected indentation");
    const line = lines[next++];
    if (line === undefined) break;
    const [key, raw] = parseEntry(line, next, seen);
    const value = withoutComment(raw);
    if (key === "columns") {
      if (value === "") readColumns();
      else if (value !== "[]") fail(next, "columns must be a list");
    } else if (key === "stale_threshold_minutes") {
      minutes = Number(value);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(minutes) || !minutes)
        fail(next, "stale_threshold_minutes must be a positive whole number");
    } else {
      unknown(key, next);
      while (nested() !== undefined) next++;
    }
  }
  return {
    columns,
    ...(minutes === undefined ? {} : { stale_threshold_minutes: minutes }),
  };
};

/** Reads the config file. No file means no defaults of your own. */
export const readBoardConfig: Effect.Effect<BoardConfig, InvalidInput> =
  Effect.suspend(() => {
    const path = configPath();
    try {
      return Effect.succeed(
        parseConfig(readFileSync(path, "utf8"), (message) => {
          process.stderr.write(`kb: ${path}: ${message}\n`);
        }),
      );
    } catch (err) {
      if ((err as { code?: string }).code === "ENOENT")
        return Effect.succeed({ columns: [] });
      return Effect.fail(
        err instanceof LineError
          ? new InvalidInput({
              message: `Invalid config ${path} on line ${err.line}: ${err.detail}`,
              line: err.line,
              path,
            })
          : new InvalidInput({
              message: `Cannot read config ${path}: ${String(err)}`,
              path,
            }),
      );
    }
  });
