import { expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { Effect } from "effect";

/** Exit codes of RFC-0004 §5 / errors.md §1 and §2: one per error code. */
export const exitCodes: Record<string, number> = {
  invalid_input: 2,
  board_required: 3,
  board_exists: 4,
  confirmation_required: 5,
  column_exists: 6,
  tag_exists: 7,
  file_exists: 8,
  not_available: 9,
  board_not_found: 10,
  ticket_not_found: 11,
  column_not_found: 12,
  reltype_not_found: 13,
  tag_not_found: 14,
  link_not_found: 15,
  already_claimed: 20,
  not_claim_holder: 21,
  cycle_detected: 22,
  tag_in_use: 23,
  ticket_changed: 24,
  column_not_empty: 25,
  reltype_in_use: 26,
  not_claimed: 27,
  schema_outdated: 30,
  schema_too_new: 31,
  db_busy: 32,
  db_corrupt: 33,
  sqlite_unsupported: 34,
  remote_unreachable: 40,
  remote_incompatible: 41,
  remote_unsupported: 42,
  holder_mismatch: 43,
  backup_failed: 50,
  restore_failed: 51,
};

/** Exit codes that are not error codes (errors.md §1 "Other exit codes"). */
export const otherExits: Record<string, number> = {
  unexpected: 1,
  findings_left: 60,
};

const loadModule = (path: string): Promise<unknown> => import(path);

/** The product's error table (`errorTable`), from the core or the client module. */
export const productErrorTable = async (): Promise<
  Record<string, unknown> | undefined
> => {
  for (const path of [
    "../../src/client/errors.ts",
    "../../src/core/errors.ts",
  ]) {
    try {
      const mod = (await loadModule(path)) as {
        errorTable?: Record<string, unknown>;
      };
      if (mod.errorTable) return mod.errorTable;
    } catch {
      // Not built yet or not exported there; try the other module.
    }
  }
  return undefined;
};

/** The product's exit code for `code`, from its `errorTable` (not the test's table). */
export const productExitOf = async (
  code: string,
): Promise<number | undefined> => {
  const entry = (await productErrorTable())?.[code];
  return typeof entry === "number"
    ? entry
    : (entry as { exit?: number } | undefined)?.exit;
};

/**
 * `Effect.flip`s `effect` and checks the error's `code` (and `_tag` is a string), its fields
 * (`fields` is a partial match) and, when given, the exit code against the product's
 * `errorTable`. `exitOrOpts` may be the exit number (plan §1.2) or `{fields?, exit?}`.
 * Returns the error.
 */
export const expectError = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  code: string,
  exitOrOpts: number | { fields?: Record<string, unknown>; exit?: number } = {},
) =>
  Effect.gen(function* () {
    const opts: { fields?: Record<string, unknown>; exit?: number } =
      typeof exitOrOpts === "number" ? { exit: exitOrOpts } : exitOrOpts;
    const err = (yield* Effect.flip(effect)) as unknown as {
      _tag: string;
      code?: string;
    };
    expect(typeof err._tag).toBe("string");
    expect(err.code).toBe(code);
    if (opts.fields) expect(err).toMatchObject(opts.fields);
    const mapped = yield* Effect.promise(() => productExitOf(err.code ?? ""));
    if (mapped === undefined) {
      throw new Error(
        `expectError: product errorTable has no exit for ${code} (src/core/errors.ts or src/client/errors.ts)`,
      );
    }
    if (opts.exit !== undefined) expect(mapped).toBe(opts.exit);
    expect(mapped).toBe(exitCodes[err.code ?? ""]);
    return err;
  });

/** A file of random bytes (not a database): opens as `db_corrupt`/`SQLITE_NOTADB`. */
export const randomBytesFile = (file: string) =>
  writeFileSync(file, crypto.getRandomValues(new Uint8Array(4096)));

/** Overwrites page 2 of an existing database file, so it opens but fails `integrity_check`. */
export const corruptPage = (file: string) => {
  const fd = require("node:fs").openSync(file, "r+");
  try {
    require("node:fs").writeSync(
      fd,
      new Uint8Array(512).fill(0xff),
      0,
      512,
      4096,
    );
  } finally {
    require("node:fs").closeSync(fd);
  }
};

/** Runs a failing effect and returns the SqlError's tag, reason tag and SQLite code and message. */
export const sqlFailure = <A, E, R>(e: Effect.Effect<A, E, R>) =>
  e.pipe(
    Effect.flip,
    Effect.map((err) => {
      const x = err as {
        _tag?: string;
        message?: string;
        reason?: { _tag?: string; cause?: { code?: string; message?: string } };
      };
      return {
        tag: x._tag,
        reason: x.reason?._tag,
        code: x.reason?.cause?.code,
        message: `${x.message ?? ""} ${x.reason?.cause?.message ?? ""}`,
      };
    }),
  );
