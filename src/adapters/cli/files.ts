// Files and stdin for the markdown commands (plan Phase 9, §4.10).
import { randomBytes } from "node:crypto";
import {
  existsSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { Effect } from "effect";
import { FileExists } from "../../client/errors.ts";
import { InvalidInputError } from "./format/errors.ts";
import type { CliIo } from "./io.ts";

/** Decodes the whole input as strict UTF-8 text; NUL is not text. */
const decodeText = (
  bytes: Uint8Array,
  source: string,
): Effect.Effect<string, InvalidInputError> => {
  const refused = () =>
    Effect.fail(
      new InvalidInputError(`${source} is not UTF-8 text. Save it as UTF-8.`),
    );
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\u0000") ? refused() : Effect.succeed(text);
  } catch {
    return refused();
  }
};

/** Reads text from a file, or from `io.stdin` when the path is `-`. */
export const readFrom = (
  io: CliIo,
  path: string,
): Effect.Effect<string, InvalidInputError> =>
  Effect.suspend(() => {
    if (path === "-") {
      const chunks: Buffer[] = [];
      for (let c = io.stdin.read(); c !== null; c = io.stdin.read())
        chunks.push(Buffer.from(c as Uint8Array));
      // Joined first: a character can be split between two chunks.
      return decodeText(Buffer.concat(chunks), "standard input");
    }
    try {
      return decodeText(readFileSync(path), path);
    } catch {
      return Effect.fail(new InvalidInputError(`Cannot read file ${path}.`));
    }
  });

/**
 * Writes `text` to `path`: refuses to overwrite unless `force`, and writes a temp file
 * in the same directory then renames onto `path`, so no half file is left behind.
 */
export const writeTo = (
  path: string,
  text: string,
  force: boolean,
): Effect.Effect<void, FileExists | InvalidInputError> =>
  Effect.suspend((): Effect.Effect<void, FileExists | InvalidInputError> => {
    if (!force && existsSync(path))
      return Effect.fail(new FileExists({ path }));
    const tmp = `${path}.tmp-${randomBytes(6).toString("hex")}`;
    try {
      writeFileSync(tmp, text, "utf8");
      renameSync(tmp, path);
      return Effect.succeed(undefined);
    } catch {
      try {
        unlinkSync(tmp);
      } catch {
        // The temp file may never have been created; nothing left to clean up.
      }
      return Effect.fail(new InvalidInputError(`Cannot write file ${path}.`));
    }
  });
