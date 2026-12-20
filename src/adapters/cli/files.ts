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

/** Reads text from a file, or from `io.stdin` when the path is `-`. */
export const readFrom = (
  io: CliIo,
  path: string,
): Effect.Effect<string, InvalidInputError> =>
  Effect.suspend(() => {
    if (path === "-") {
      const chunks: string[] = [];
      for (;;) {
        const chunk = io.stdin.read();
        if (chunk === null || chunk === undefined) break;
        chunks.push(chunk);
      }
      return Effect.succeed(chunks.join(""));
    }
    try {
      return Effect.succeed(readFileSync(path, "utf8"));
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
