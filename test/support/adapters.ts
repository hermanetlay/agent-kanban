// Adapter helpers (plan 1.2). They load the adapters dynamically and loosely,
// because the CLI, MCP, TUI and serve modules are not built yet. The assumed
// entry points are named in each helper; the owners of the adapters adjust
// them here if the real API differs.
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, ManagedRuntime } from "effect";
import { TestClock } from "effect/testing";
import { migrate } from "../../src/core/migrations.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import { setClock, T0 } from "./clock.ts";
import { Handle, type KbHome, loadCore, seedF3, tmpKbHome } from "./core.ts";
import { TABLES } from "./sql.ts";
import { tmpDirTracked } from "./tmp.ts";

// biome-ignore lint/suspicious/noExplicitAny: adapters are loaded loosely until they exist
type Any = any;

export interface CliResult {
  stdout: string;
  stderr: string;
  exit: number;
}

/** A pull-style stdin stream the CLI can read lazily; each read returns its next chunk or `null`. */
export interface StdinReader {
  read: (size?: number) => string | null;
}

const lazyStdin = (text: string): StdinReader => {
  let sent = false;
  return {
    read: () => {
      if (sent) return null;
      sent = true;
      return text;
    },
  };
};

/** The environment for a `tmpKbHome()`, with `extra` applied (undefined removes a key). */
const homeEnv = (
  kb: KbHome,
  extra: Record<string, string | undefined> = {},
): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  env.KB_HOME = kb.home;
  env.HOME = join(dirname(kb.home), "home");
  env.XDG_DATA_HOME = kb.xdgData;
  env.XDG_CONFIG_HOME = kb.xdgConfig;
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
};

/**
 * Calls the CLI entry point in-process against a `tmpKbHome()`. Assumes
 * `src/adapters/cli/index.ts` exports `run(argv, io): Promise<number>` where
 * `io = {stdout(s), stderr(s), tty, stdin, env, client?}` and `io.stdin` is a lazy
 * `StdinReader` (`read()` returns the next chunk or `null`), so commands that never need
 * stdin never read it. `tty: true` selects readable text, `false` selects JSON. Pass `home`
 * (from `tmpKbHome()` or `cliHome()`) to reuse a store across calls, and `client` (a
 * `KanbanClient` layer) to inject a client for the unexpected-error case.
 */
export const runCli = async (
  args: string[],
  opts: {
    env?: Record<string, string | undefined>;
    tty?: boolean;
    /** Text made available through a lazy reader; never read unless the command asks for stdin. */
    stdin?: string | StdinReader;
    /** Custom stdin reader (for example a read-counting spy); takes precedence over `stdin`. */
    stdinSpy?: StdinReader;
    home?: KbHome;
    client?: Any;
  } = {},
): Promise<CliResult> => {
  const extra = Object.fromEntries(
    Object.entries(opts.env ?? {}).filter(([, v]) => v !== undefined),
  ) as Record<string, string>;
  const kb = opts.home ?? tmpKbHome(extra);
  if (typeof kb.home !== "string") {
    throw new Error("runCli: home must be a KbHome from tmpKbHome()");
  }
  const stdin: StdinReader =
    opts.stdinSpy ??
    (typeof opts.stdin === "string" || opts.stdin === undefined
      ? lazyStdin(opts.stdin ?? "")
      : opts.stdin);
  try {
    const cli = (await import("../../src/adapters/cli/index.ts")) as Any;
    if (typeof cli.run !== "function")
      throw new Error("CLI entry point `run` is not built yet");
    let stdout = "";
    let stderr = "";
    const exit = await cli.run(args, {
      stdout: (s: string) => {
        stdout += s;
      },
      stderr: (s: string) => {
        stderr += s;
      },
      tty: opts.tty ?? false,
      stdin,
      env: homeEnv(kb, opts.env),
      client: opts.client,
    });
    return { stdout, stderr, exit };
  } finally {
    if (!opts.home) kb.restore();
  }
};

/**
 * A fresh temp store home (`tmpKbHome()`), optionally seeded with `seed` (for example
 * `seedF2()` or `seedF2`, an Effect or a function returning one). The seed runs through
 * `seedHome` under the TestClock at T0; call `home.restore()` when done.
 */
export const cliHome = async (
  seed?:
    | Effect.Effect<unknown, unknown, Any>
    | (() => Effect.Effect<unknown, unknown, Any>),
): Promise<KbHome> => {
  const kb = tmpKbHome();
  if (seed !== undefined) {
    try {
      await seedHome(kb, typeof seed === "function" ? seed() : seed);
    } catch (err) {
      kb.restore();
      throw err;
    }
  }
  return kb;
};

type Row = Record<string, unknown>;
type Param = string | number | null;

/**
 * Runs `sqlText` against the store file of `home` on a short-lived connection and returns
 * the rows as plain objects. Works on any `KbHome` without needing `withCore` or `SqlClient`.
 */
export const rawSqlAt = async <T extends object = Row>(
  home: KbHome,
  sqlText: string,
  params: Param[] = [],
): Promise<T[]> => {
  const db = new Database(home.file);
  try {
    const rows = db.query(sqlText).all(...params) as T[];
    return rows.map((r) => ({ ...r }));
  } finally {
    db.close();
  }
};

/**
 * Every row of the named tables (default: all that exist) in `home`'s store file, ordered by
 * rowid, as plain data. The file-backed counterpart of `snapshot()` for CLI tests.
 */
export const storeSnapshot = async (
  home: KbHome,
  tables?: readonly string[],
): Promise<Record<string, Row[]>> => {
  const db = new Database(home.file);
  try {
    const existing = (
      db
        .query(
          "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name != 'effect_sql_migrations'",
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    const names = (tables ?? TABLES).filter((t) => existing.includes(t));
    const out: Record<string, Row[]> = {};
    for (const t of names)
      out[t] = (
        db.query(`select * from ${t} order by rowid`).all() as Row[]
      ).map((r) => ({ ...r }));
    return out;
  } finally {
    db.close();
  }
};

/**
 * Checkpoints the WAL on `home`'s store file, then returns the SHA-256 of the file plus
 * `storeSnapshot(home)`. The file-backed counterpart of `dbSnapshot()` for CLI tests.
 */
export const storeDbSnapshot = async (
  home: KbHome,
): Promise<{ sha256: string; rows: Record<string, Row[]> }> => {
  const db = new Database(home.file);
  try {
    db.run("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  const sha256 = createHash("sha256")
    .update(readFileSync(home.file))
    .digest("hex");
  return { sha256, rows: await storeSnapshot(home) };
};

export interface McpHandle {
  listTools: () => Promise<
    { name: string; description?: string; inputSchema?: unknown }[]
  >;
  callTool: (
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    isError?: boolean;
    content: { type: string; text: string }[];
    structuredContent?: unknown;
  }>;
  close: () => Promise<void>;
}

export interface McpOptions {
  /** A store home (for example from `seedF2()`); `store` is an accepted alias. */
  home?: KbHome;
  store?: KbHome;
  env?: Record<string, string | undefined>;
  /** Sets `PRAGMA user_version` on the store before starting the server. */
  userVersion?: number;
  /** Store-level failure fixture: `outdated` (version 0), `too_new` (version 2), `locked` (exclusive write lock). */
  storeState?: "outdated" | "too_new" | "locked";
  /** A `KanbanClient` layer override. */
  client?: Any;
}

const setUserVersion = (file: string, version: number): void => {
  const db = new Database(file);
  try {
    db.run(`PRAGMA user_version = ${version}`);
  } finally {
    db.close();
  }
};

const lockStore = (file: string): (() => void) => {
  const db = new Database(file);
  try {
    db.run("PRAGMA busy_timeout = 0");
    db.run("BEGIN EXCLUSIVE");
  } catch (err) {
    db.close();
    throw err;
  }
  return () => {
    try {
      db.run("ROLLBACK");
    } catch {
      // already rolled back
    }
    db.close();
  };
};

/** Seeds the store home `kb` with `seed` (for example `seedF2()`) at clock T0. */
export const seedHome = async (kb: KbHome, seed: Any): Promise<void> => {
  const { mkdirSync } = await import("node:fs");
  const { withClock, T0 } = await import("./clock.ts");
  const { SqliteLive } = await import("../../src/core/sqlite.ts");
  const { migrate } = await import("../../src/core/migrations.ts");
  const { BunServices } = await import("@effect/platform-bun");
  mkdirSync(kb.home, { recursive: true });
  const core = await loadCore();
  const handle = Layer.succeed(Handle, { kb, core: core !== undefined });
  let layer: Any;
  if (core) {
    const base = core.CoreLive.pipe(Layer.provide(BunServices.layer));
    const own = SqliteLive(kb.file).pipe(Layer.provide(base));
    layer = Layer.mergeAll(base, own, handle);
  } else {
    const own = Layer.effectDiscard(migrate).pipe(
      Layer.provideMerge(SqliteLive(kb.file)),
    );
    layer = Layer.mergeAll(own, handle);
  }
  const run = Effect.gen(function* () {
    yield* Handle;
    yield* seed;
  });
  await Effect.runPromise(
    Effect.scoped(
      run.pipe(withClock(T0), Effect.provide(layer)),
    ) as Effect.Effect<void, never>,
  );
};

/**
 * Starts the MCP server in-process on a linked transport pair (McpTest, RFC-0006 §6),
 * runs `body` with its handle, and closes the server (and the temp home, when it made
 * one) in `finally`. Assumes `src/adapters/mcp/index.ts` exports
 * `startTest({env, client?}): Promise<McpHandle>`.
 */
export const withMcp = async (
  opts: McpOptions = {},
  body: (mcp: McpHandle) => Promise<void> | void,
): Promise<void> => {
  const extra = Object.fromEntries(
    Object.entries(opts.env ?? {}).filter(([, v]) => v !== undefined),
  ) as Record<string, string>;
  const supplied = opts.home ?? (opts.store as Any);
  const isHome = supplied !== undefined && typeof supplied?.home === "string";
  const kb: KbHome = isHome ? (supplied as KbHome) : tmpKbHome(extra);
  const seed = supplied !== undefined && !isHome ? supplied : undefined;
  const ownsHome = !isHome;
  let unlock: (() => void) | undefined;
  try {
    if (seed !== undefined) await seedHome(kb, seed);
    const version =
      opts.userVersion ??
      (opts.storeState === "outdated"
        ? 0
        : opts.storeState === "too_new"
          ? 2
          : undefined);
    if (version !== undefined) setUserVersion(kb.file, version);
    if (opts.storeState === "locked") unlock = lockStore(kb.file);
    const mcp = (await import("../../src/adapters/mcp/index.ts")) as Any;
    if (typeof mcp.startTest !== "function")
      throw new Error("MCP `startTest` is not built yet");
    const h: McpHandle = await mcp.startTest({
      env: homeEnv(kb, opts.env),
      client: opts.client,
    });
    try {
      await body(h);
    } finally {
      await h.close();
    }
  } finally {
    unlock?.();
    if (ownsHome) kb.restore();
  }
};

/** The TUI view model and action queue driven without a terminal (RFC-0007). */
export interface TuiHarness {
  /** The app's startup: schema status check, then load; on mismatch records `exitRequest`. */
  start(): Effect.Effect<void>;
  /** (Re)load the board view. */
  load(): Effect.Effect<void>;
  /** A key through the action queue, for example `"L"`. */
  press(key: string): Effect.Effect<void>;
  /** The view model, read synchronously. */
  state(): { status: string; [k: string]: unknown };
  status(): string;
  /** Recorded client calls. */
  calls(): { operation: string }[];
  exitRequest(): { code: number; error: string } | undefined;
  /** Count of board reloads. */
  reloads(): number;
  lastReloadCause(): "action" | "changes" | "start" | string;
  /** Changes signals received. */
  changesSignals(): number;
}

/**
 * Runs the TUI harness against a store, like `withCore`: a fresh temp home (or `opts.home`,
 * restored in `finally` only when `withTui` created it), `CoreLive` when it exists, the
 * test's own `SqlClient`, `Handle` and a `TestClock` at T0. The body seeds the store and
 * sets `PRAGMA user_version` before calling the harness's `start()`/`load()`; the harness
 * is built first but must not read the store until then. Assumes
 * `src/adapters/tui/index.ts` exports `makeHarness({home, env, layer?})` (returning the
 * harness, or a Promise of it); the harness is called with `{ home: kb }`.
 */
export const withTui = async <A, E>(
  body: (tui: TuiHarness) => Effect.Effect<A, E, Any>,
  opts: {
    home?: KbHome;
    env?: Record<string, string | undefined>;
  } = {},
): Promise<A> => {
  const extra = Object.fromEntries(
    Object.entries(opts.env ?? {}).filter(([, v]) => v !== undefined),
  ) as Record<string, string>;
  const ownsHome = opts.home === undefined;
  const kb = opts.home ?? tmpKbHome(extra);
  const core = await loadCore();
  try {
    mkdirSync(kb.home, { recursive: true });
    const handle = Layer.succeed(Handle, { kb, core: core !== undefined });
    const clock = TestClock.layer();
    let layer: Any;
    if (core) {
      const base = (core.CoreLive as Layer.Layer<Any, Any, Any>).pipe(
        Layer.provide(BunServices.layer),
      );
      const own = SqliteLive(kb.file).pipe(Layer.provide(base));
      layer = Layer.mergeAll(base, own, handle, clock);
    } else {
      const own = Layer.effectDiscard(migrate).pipe(
        Layer.provideMerge(SqliteLive(kb.file)),
      );
      layer = Layer.mergeAll(own, handle, clock);
    }
    const tuiMod = (await import("../../src/adapters/tui/index.ts")) as Any;
    if (typeof tuiMod.makeHarness !== "function")
      throw new Error("TUI `makeHarness` is not built yet");
    const tui = (await tuiMod.makeHarness({ home: kb })) as TuiHarness;
    return await Effect.runPromise(
      Effect.scoped(
        Effect.andThen(setClock(T0), body(tui)).pipe(Effect.provide(layer)),
      ) as Effect.Effect<A, never>,
    );
  } finally {
    if (ownsHome) kb.restore();
  }
};

/** A small shell script in a temp dir that edits (appends `script`'s text) or waits on the file; use as `EDITOR`. */
export const fakeEditor = (
  script: { append?: string; replace?: string; sleep?: number } = {},
): string => {
  const dir = tmpDirTracked("kb-editor-");
  const file = join(dir, "editor.sh");
  const lines = ["#!/bin/sh"];
  if (script.sleep) lines.push(`sleep ${script.sleep}`);
  if (script.replace !== undefined)
    lines.push(`printf '%s' '${script.replace.replace(/'/g, "'\\''")}' > "$1"`);
  if (script.append !== undefined)
    lines.push(`printf '%s' '${script.append.replace(/'/g, "'\\''")}' >> "$1"`);
  writeFileSync(file, `${lines.join("\n")}\n`);
  chmodSync(file, 0o755);
  return file;
};

/**
 * Starts `kb serve` in-process over a store. Assumes
 * `src/adapters/serve/index.ts` exports `start({port, headers, env}): Promise<{url, close}>`;
 * `env` is `homeEnv(kb, opts.env)` (KB_HOME/HOME/XDG_* for the store plus `opts.env`
 * overrides), as in `withMcp`.
 *
 * Options: `port` defaults to 0; `headers` are forwarded. `home` may be a `KbHome`
 * (used as-is and NOT restored by `close`), or a seed Effect such as `seedF2()` (a temp
 * home is created, seeded via `seedHome` and restored by `close`); without `home` a temp
 * empty store is created and restored, as before. `userVersion` sets
 * `PRAGMA user_version` on the store file before starting.
 */
export const withServe = async (
  opts: {
    headers?: Record<string, string>;
    port?: number;
    home?: KbHome | Effect.Effect<Any, Any, Any>;
    env?: Record<string, string | undefined>;
    userVersion?: number;
  } = {},
): Promise<{ url: string; close: () => Promise<void> }> => {
  const extra = Object.fromEntries(
    Object.entries(opts.env ?? {}).filter(([, v]) => v !== undefined),
  ) as Record<string, string>;
  const supplied = opts.home as Any;
  const isHome = supplied !== undefined && typeof supplied?.home === "string";
  const kb: KbHome = isHome ? (supplied as KbHome) : tmpKbHome(extra);
  const seed = supplied !== undefined && !isHome ? supplied : undefined;
  const ownsHome = !isHome;
  const servePath = "../../src/adapters/serve/index.ts";
  const serve = (await import(servePath).catch(() => ({}))) as Any;
  if (typeof serve.start !== "function") {
    if (ownsHome) kb.restore();
    throw new Error("`kb serve` is not built yet");
  }
  try {
    if (seed !== undefined) await seedHome(kb, seed);
    if (opts.userVersion !== undefined)
      setUserVersion(kb.file, opts.userVersion);
    const s = await serve.start({
      port: opts.port ?? 0,
      headers: opts.headers,
      env: homeEnv(kb, opts.env),
    });
    return {
      url: s.url,
      close: async () => {
        try {
          await s.close();
        } finally {
          if (ownsHome) kb.restore();
        }
      },
    };
  } catch (e) {
    if (ownsHome) kb.restore();
    throw e;
  }
};

type SetupName =
  "claim-LPF1-1" | "link-LPF1-3-depends-LPF1-1" | "tag-a-on-LPF1-1";

type Exec = <A>(eff: Effect.Effect<A, any, any>) => Promise<A>;

const runSetup = async (
  client: Any,
  setup: SetupName,
  exec: Exec,
): Promise<void> => {
  switch (setup) {
    case "claim-LPF1-1":
      await exec(
        client.claimTicket({
          id: "LPF1-1",
          holder: "agent-a",
        }) as Effect.Effect<Any>,
      );
      return;
    case "link-LPF1-3-depends-LPF1-1":
      await exec(
        client.linkTickets({
          from: "LPF1-3",
          type: "depends-on",
          to: "LPF1-1",
        }) as Effect.Effect<Any>,
      );
      return;
    case "tag-a-on-LPF1-1":
      await exec(
        client.updateTicket({
          id: "LPF1-1",
          tags_add: ["a"],
        }) as Effect.Effect<Any>,
      );
      return;
  }
};

/**
 * Disposable local client over a fresh F3 store (RFC-0004 §8 / plan §1.2).
 * Each call creates its own temp KB_HOME + runtime; `close` disposes both.
 */
export const makeLocalClient = async (): Promise<{
  client: Any;
  run: <A>(eff: Effect.Effect<A, any, any>) => Promise<A>;
  close: () => Promise<void>;
}> => {
  const kb = tmpKbHome();
  const core = await loadCore();
  if (!core?.CoreLive) {
    kb.restore();
    throw new Error("core services not built yet");
  }
  const { KanbanClient } = (await import("../../src/client/index.ts")) as Any;
  if (!KanbanClient?.local) {
    kb.restore();
    throw new Error("KanbanClient.local is not built yet");
  }
  const base = (core.CoreLive as Layer.Layer<any, any, any>).pipe(
    Layer.provide(BunServices.layer),
  );
  // provideMerge keeps CoreLive services visible for seedF3(); Handle is needed by seed helpers.
  const layer = Layer.mergeAll(
    (KanbanClient.local as Layer.Layer<any, any, any>).pipe(
      Layer.provideMerge(base),
    ),
    Layer.succeed(Handle, { kb, core: true }),
  );
  const runtime = ManagedRuntime.make(layer);
  const run = <A>(eff: Effect.Effect<A, any, any>) => runtime.runPromise(eff);
  try {
    await run(seedF3() as Effect.Effect<void>);
    const client = await run(
      Effect.gen(function* () {
        return yield* KanbanClient as Any;
      }) as unknown as Effect.Effect<Any>,
    );
    return {
      client,
      run,
      close: async () => {
        await runtime.dispose();
        kb.restore();
      },
    };
  } catch (e) {
    await runtime.dispose().catch(() => {});
    kb.restore();
    throw e;
  }
};

/**
 * The RFC-0004 §9 contract tests as a function of a `KanbanClient`, so the same suite runs
 * against `local` now and `remote` in M8. `make` builds a client over a fresh F3 store.
 * Each case is a plain async function; the caller registers them with `test`.
 */
export const contractSuite = (
  make: () => Promise<{
    client: Any;
    run?: <A>(eff: Effect.Effect<A, any, any>) => Promise<A>;
    close: () => Promise<void>;
  }>,
  inputs?: {
    valid: Record<
      string,
      { input?: Record<string, unknown>; setup?: SetupName }
    >;
  },
): { name: string; run: () => Promise<void> }[] => {
  const cases: { name: string; run: () => Promise<void> }[] = [
    {
      name: "reports its contract version",
      run: async () => {
        const { client, run, close } = await make();
        const exec = run ?? ((eff: any) => Effect.runPromise(eff));
        try {
          // `schemaStatus` is the RFC-0004 operation (version is not).
          const v = await exec(client.schemaStatus() as Effect.Effect<Any>);
          if (typeof (v as Any).expected !== "number")
            throw new Error("schemaStatus.expected missing");
        } finally {
          await close();
        }
      },
    },
  ];

  if (inputs?.valid) {
    for (const [op, spec] of Object.entries(inputs.valid)) {
      cases.push({
        name: `${op} accepts a valid input`,
        run: async () => {
          const { client, run, close } = await make();
          const exec = run ?? ((eff: any) => Effect.runPromise(eff));
          try {
            if (spec.setup) await runSetup(client, spec.setup, exec);
            const eff =
              spec.input === undefined
                ? (client as any)[op]()
                : (client as any)[op](spec.input);
            await exec(eff as Effect.Effect<Any>);
          } finally {
            await close();
          }
        },
      });
    }
  }

  return cases;
};

const importRe =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;

const tsFiles = (dir: string): string[] => {
  const names = readdirSync(dir);
  return names.flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return tsFiles(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
};

/**
 * Reads the TypeScript files under `dir` and returns the import specifiers that match any of
 * `patterns`, as `<file> imports <specifier>` strings. Empty means clean.
 */
export const forbiddenImports = (
  dir: string,
  patterns: (RegExp | string)[],
): string[] =>
  tsFiles(dir).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(importRe)].flatMap((m) => {
      const spec = m[1] ?? m[2] ?? m[3] ?? m[4] ?? "";
      const hit = patterns.some((p) =>
        typeof p === "string" ? spec === p || spec.startsWith(p) : p.test(spec),
      );
      return hit ? [`${file} imports ${spec}`] : [];
    }),
  );

/** Every property name in a Schema's AST (walks TypeLiteral, Union, Arrays, Suspend, Declaration). */
export const schemaFieldNames = (schema: Any): string[] => {
  const names = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (node: Any): void => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    for (const key of ["propertySignatures", "fields"]) {
      const ps = node[key];
      if (Array.isArray(ps))
        for (const p of ps) {
          if (p?.name !== undefined) names.add(String(p.name));
          walk(p?.type);
        }
      else if (ps && typeof ps === "object")
        for (const [k, v] of Object.entries(ps)) {
          names.add(k);
          walk(v);
        }
    }
    for (const key of [
      "types",
      "elements",
      "rest",
      "members",
      "ast",
      "from",
      "to",
      "type",
    ]) {
      const v = node[key];
      if (Array.isArray(v)) v.forEach(walk);
      else walk(v);
    }
    if (typeof node.thunk === "function") walk(node.thunk());
  };
  walk(schema?.ast ?? schema);
  return [...names];
};

export { loadCore };
