// Helpers the tests import that plan section 1.2 does not list. Each is a stub or a thin
// wrapper: it works where it only needs the store handle, and it fails with "not built yet"
// where it needs a hook the core, the adapters or the harness do not have. Fill them in as
// the code appears. The comment on each says what it must do.

import { expect } from "bun:test";
import { copyFileSync } from "node:fs";
import { inspect } from "node:util";
import { Effect, Exit, Layer } from "effect";
import {
  type ChangesPollEvent,
  setChangesPollObserver,
} from "../../src/core/changes.ts";
import { Handle, withCore } from "./core.ts";
import { FAULT_MARKER } from "./faults.ts";
import { rawSql } from "./sql.ts";
import { tmpDbFile } from "./store.ts";

// biome-ignore lint/suspicious/noExplicitAny: shapes of unbuilt modules
type Any = any;

const notBuilt = (what: string) =>
  new Error(`test helper not built yet: ${what}`);

/** The store file (`<KB_HOME>/kb.sqlite`) of the test's `Handle`. */
export const storeFile = () =>
  Effect.gen(function* () {
    return (yield* Handle).kb.file;
  });

/** The store directory (`KB_HOME`) of the test's `Handle`. */
export const storeDir = () =>
  Effect.gen(function* () {
    return (yield* Handle).kb.home;
  });

/** Runs `effect` and expects it to fail with the injected fault (a defect from `withFault`). Returns the exit. */
export const expectFault = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(effect);
    expect(Exit.isFailure(exit)).toBe(true);
    // InjectedFault keeps the marker in Error.message, which is non-enumerable
    // and dropped by JSON.stringify; util.inspect renders the error message.
    expect(inspect(exit, { depth: 10 })).toContain(FAULT_MARKER);
    return exit;
  });

/**
 * Counts the polls of `Changes` (RFC-0003 §3) and tells when its connection closes.
 * Returns `{count(), connectionClosed(), errors()}`, each an Effect.
 * Built on the `setChangesPollObserver` hook exported by `Changes`; the observer
 * is installed for the current scope and cleared when that scope ends.
 */
export const pollCounter = () =>
  Effect.gen(function* () {
    let count = 0;
    let closed = false;
    const errors: unknown[] = [];
    const onEvent = (event: ChangesPollEvent): void => {
      if (event.kind === "poll") {
        count++;
      } else if (event.kind === "close") {
        closed = true;
      } else if (event.kind === "error") {
        errors.push(event.error);
      }
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => setChangesPollObserver(onEvent)),
      () => Effect.sync(() => setChangesPollObserver(undefined)),
    );
    return {
      count: () => Effect.sync(() => count),
      connectionClosed: () => Effect.sync(() => closed),
      errors: () => Effect.sync(() => [...errors]),
    };
  });

/**
 * Runs `effect` on a core that expects schema version `n`, over the store at `file`.
 * Opens the core with `withCore`'s `expectedVersion` and `file` options.
 */
export const withExpectedVersion = <A, E>(
  n: number,
  file: string,
  effect: Effect.Effect<A, E, Any>,
): Effect.Effect<A, unknown, Any> =>
  Effect.tryPromise({
    try: () => withCore(effect, { expectedVersion: n, file }),
    catch: (error) => error,
  });

/** Runs raw SQL with foreign keys switched off for the statement, for rows the services cannot make. */
export const rawFkOff = <T extends object = Any>(
  sqlText: string,
  params: (string | number | null)[] = [],
) =>
  Effect.gen(function* () {
    yield* rawSql("PRAGMA foreign_keys = OFF");
    return yield* rawSql<T>(sqlText, params).pipe(
      Effect.ensuring(rawSql("PRAGMA foreign_keys = ON").pipe(Effect.orDie)),
    );
  });

/** Seeds a store with `seed` (for example `seedF2`) and returns the path of a copy of its file. */
export const copyStore = async (
  seed: () => Effect.Effect<Any, Any, Any>,
): Promise<string> => {
  const dest = tmpDbFile();
  await withCore(
    Effect.gen(function* () {
      yield* seed();
      yield* rawSql("PRAGMA wal_checkpoint(TRUNCATE)");
      const h = yield* Handle;
      yield* Effect.sync(() => copyFileSync(h.kb.file, dest));
    }),
  );
  return dest;
};

/** A client layer whose operations all die, for the unexpected-error cases. */
export const dyingClientLayer: Layer.Layer<never> = Layer.effectDiscard(
  Effect.die(notBuilt("dyingClientLayer needs the KanbanClient service")),
);

/** An MCP server whose handler dies, with stderr captured through `onStderr`. */
export const withMcpDefect = async (
  _opts: { onStderr: (s: string) => void },
  _body: (mcp: Any) => Promise<void>,
): Promise<void> => {
  throw notBuilt("withMcpDefect needs the MCP server");
};

/**
 * Returns `{home, args, env, client?, cleanup?}` that makes the CLI fail with `code`
 * (or exit 60 for `findings_left`, exit 1 for `unexpected`). Each code gets its own
 * fixture: a seeded `tmpKbHome()`, a corrupt file, a stale markdown file, a held write
 * lock, or an injected dying client. Call `cleanup()` and `home.restore()` when done.
 */
export const errorCases = async (
  code: string,
): Promise<{
  home: Any;
  args: string[];
  env: Record<string, string>;
  client?: Any;
  cleanup?: () => void | Promise<void>;
}> => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { Database } = await import("bun:sqlite");
  const coreMod = await import("./core.ts");
  const clockMod = await import("./clock.ts");
  const { seedHome } = await import("./adapters.ts");

  const kb = coreMod.tmpKbHome();
  let cleanup: (() => void | Promise<void>) | undefined;
  const now = clockMod.T0;

  const writeDb = (fn: (db: Any) => void): void => {
    const db = new Database(kb.file);
    try {
      fn(db);
    } finally {
      db.close();
    }
  };

  try {
    switch (code) {
      case "invalid_input":
        // CLI argument error: parse fails before the store is touched (TC-CLI-002).
        return { home: kb, args: ["nope"], env: {} };
      case "board_required":
        await seedHome(kb, coreMod.seedF3());
        return { home: kb, args: ["ticket", "list"], env: {} };
      case "board_exists":
        await seedHome(kb, coreMod.seedF3());
        return { home: kb, args: ["board", "create", "Ops Team"], env: {} };
      case "confirmation_required":
        await seedHome(kb, coreMod.seedF2());
        return { home: kb, args: ["ticket", "purge", "LPF1-1"], env: {} };
      case "board_not_found":
        await seedHome(kb, coreMod.seedF3());
        return {
          home: kb,
          args: ["ticket", "list", "--board", "NOPE9"],
          env: {},
        };
      case "ticket_not_found":
        await seedHome(kb, coreMod.seedF3());
        return { home: kb, args: ["ticket", "get", "LPF1-99"], env: {} };
      case "already_claimed":
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) =>
          db.run(
            "insert into claims (ticket_id, holder, claimed_at) values ('LPF1-2', 'agent-a', '" +
              now +
              "')",
          ),
        );
        return {
          home: kb,
          args: ["ticket", "claim", "LPF1-2", "--as", "agent-b"],
          env: {},
        };
      case "not_claim_holder":
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) =>
          db.run(
            "insert into claims (ticket_id, holder, claimed_at) values ('LPF1-2', 'agent-a', '" +
              now +
              "')",
          ),
        );
        return {
          home: kb,
          args: ["ticket", "release", "LPF1-2", "--as", "agent-b"],
          env: {},
        };
      case "cycle_detected":
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) =>
          db.run(
            "insert into links (from_id, type, to_id) values ('LPF1-2', 'depends-on', 'LPF1-1')",
          ),
        );
        return {
          home: kb,
          args: ["ticket", "link", "LPF1-1", "depends-on", "LPF1-2"],
          env: {},
        };
      case "tag_in_use":
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) => {
          db.run(
            "insert into tags (board_id, ticket_id, tag) values ('LPF1', 'LPF1-2', 'a')",
          );
          db.run(
            "insert into tags (board_id, ticket_id, tag) values ('LPF1', 'LPF1-3', 'b')",
          );
          db.run(
            "insert into claims (ticket_id, holder, claimed_at) values ('LPF1-2', 'agent-a', '" +
              now +
              "')",
          );
        });
        return {
          home: kb,
          args: ["tag", "delete", "a", "--replace-with", "b"],
          env: {},
        };
      case "ticket_changed": {
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) =>
          db.run("update tickets set rev = 2 where id = 'LPF1-1'"),
        );
        const f = path.join(kb.home, "stale.md");
        fs.writeFileSync(f, "---\nid: LPF1-1\nrev: 1\ntitle: One\n---\nbody\n");
        return {
          home: kb,
          args: ["ticket", "update", "LPF1-1", "--from", f],
          env: {},
        };
      }
      case "schema_outdated":
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) => db.run("PRAGMA user_version = 0"));
        return { home: kb, args: ["board", "list"], env: {} };
      case "schema_too_new":
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) => db.run("PRAGMA user_version = 2"));
        return { home: kb, args: ["board", "list"], env: {} };
      case "db_busy": {
        await seedHome(kb, coreMod.seedF2());
        const db = new Database(kb.file);
        db.run("PRAGMA busy_timeout = 0");
        db.run("BEGIN IMMEDIATE");
        cleanup = () => {
          try {
            db.run("ROLLBACK");
          } catch {
            // already rolled back
          }
          db.close();
        };
        return {
          home: kb,
          args: ["board", "create", "Busy Board"],
          env: {},
          cleanup,
        };
      }
      case "db_corrupt": {
        fs.mkdirSync(kb.home, { recursive: true });
        fs.writeFileSync(kb.file, crypto.getRandomValues(new Uint8Array(4096)));
        return { home: kb, args: ["board", "list"], env: {} };
      }
      case "sqlite_unsupported":
        // In-process, the bun test preload has already called Database.setCustomSQLite,
        // so a missing KB_SQLITE_LIB may never be read. This case may need a subprocess
        // run once the CLI exists.
        return {
          home: kb,
          args: ["board", "list"],
          env: {
            KB_SQLITE_LIB: path.join(path.dirname(kb.home), "missing.dylib"),
          },
        };
      case "unexpected":
        return {
          home: kb,
          args: ["board", "list"],
          env: {},
          client: dyingClientLayer,
        };
      case "findings_left":
        await seedHome(kb, coreMod.seedF2());
        writeDb((db) =>
          db.run("delete from ticket_bodies where ticket_id = 'LPF1-1'"),
        );
        return { home: kb, args: ["doctor"], env: {} };
      default:
        throw new Error(`errorCases: no fixture for ${code}`);
    }
  } catch (err) {
    cleanup?.();
    kb.restore();
    throw err;
  }
};
