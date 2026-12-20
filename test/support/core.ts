// Core fixtures (plan 1.2). The helpers are written against the planned API of
// RFC-0003: src/core/index.ts exports CoreLive and the services Boards, Tickets,
// Tags, Links, Claims, Query, Db, Faults, Changes. Until those exist, withCore
// falls back to a migrated store with only the SQL client, and the seeds use
// raw queries, so data-layer tests run now.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { effect } from "reylo/effect";
import { migrate } from "../../src/core/migrations.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import {
  addLink,
  addTag,
  appendClaimLog,
  claimTicket,
  createBoard,
  createTicket,
  insertColumn,
  insertDefaultColumns,
  insertDefaultReltypes,
  insertTicketBody,
  nextTicketNumber,
} from "../../src/queries/generated.ts";
import { setClock, T0 } from "./clock.ts";
import { type FaultSpec, withFault } from "./faults.ts";
import { tmpDirTracked } from "./tmp.ts";

// biome-ignore lint/suspicious/noExplicitAny: the core services are loaded loosely until they exist
type Any = any;

/** The core module, if the services are built. */
export const loadCore = async (): Promise<Any | undefined> => {
  const m = (await import("../../src/core/index.ts")) as Any;
  return m.CoreLive ? m : undefined;
};

export interface KbHome {
  /** The store directory (`KB_HOME`). */
  home: string;
  /** `<home>/kb.sqlite`. */
  file: string;
  xdgData: string;
  xdgConfig: string;
  /** `~/.config/kb/config.yaml` under the temp HOME. */
  configFile: string;
  restore: () => void;
}

const ENV_KEYS = [
  "KB_HOME",
  "HOME",
  "XDG_DATA_HOME",
  "XDG_CONFIG_HOME",
  "KB_AGENT",
] as const;

/** F0: a new empty temp directory as KB_HOME, with HOME and XDG paths in temp too. Call `restore()` after. */
export const tmpKbHome = (extraEnv: Record<string, string> = {}): KbHome => {
  const root = tmpDirTracked("kb-home-");
  const home = join(root, "store");
  const userHome = join(root, "home");
  const xdgData = join(root, "xdg-data");
  const xdgConfig = join(root, "xdg-config");
  for (const d of [userHome, xdgData, xdgConfig])
    mkdirSync(d, { recursive: true });
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const touched = new Set<string>(ENV_KEYS);
  process.env.KB_HOME = home;
  process.env.HOME = userHome;
  process.env.XDG_DATA_HOME = xdgData;
  process.env.XDG_CONFIG_HOME = xdgConfig;
  delete process.env.KB_AGENT;
  for (const [k, v] of Object.entries(extraEnv)) {
    if (!touched.has(k)) saved[k] = process.env[k];
    touched.add(k);
    process.env[k] = v;
  }
  return {
    home,
    file: join(home, "kb.sqlite"),
    xdgData,
    xdgConfig,
    configFile: join(xdgConfig, "kb", "config.yaml"),
    restore: () => {
      for (const k of touched) {
        const v = saved[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
};

/** The store handle seeds return and `withCore` provides. */
export class Handle extends Context.Service<
  Handle,
  { kb: KbHome; core: boolean }
>()("test/Handle") {}

export interface WithCoreOptions {
  /** Start time of the TestClock. Default T0. */
  clock?: string;
  /** Extra environment variables (set before the store opens). */
  env?: Record<string, string>;
  /** Override the schema version the app expects. */
  expectedVersion?: number;
  /**
   * Build the core with a failing `Faults` layer at this point (for example
   * `"tickets.create.after-ticket-insert"`). The hook dies with `InjectedFault`
   * inside the transaction, which rolls back. With `{ point, gate }` the hook blocks
   * at the point instead (see `makeFaultGate`), for tests that interrupt a write
   * while it holds the transaction open.
   */
  fault?: FaultSpec;
  /** Receives each warning line the core writes to stderr. */
  onWarning?: (line: string) => void;
  /** Open the core over a copy of this store file instead of a fresh empty store. */
  file?: string;
  /** Called with the temp home after the run (also when it fails), before the home is removed. */
  beforeRestore?: (kb: KbHome) => void;
}

/** Taps the process stderr and console warning channels until the returned stop function runs. */
const captureWarnings = (onLine: (line: string) => void): (() => void) => {
  let buffered = "";
  const emit = (text: string) => {
    const lines = (buffered + text).split(/\r?\n/);
    buffered = lines.pop() ?? "";
    for (const line of lines) if (line.length > 0) onLine(line);
  };
  const originalWrite = process.stderr.write;
  const originalWarn = console.warn;
  const originalError = console.error;
  let inConsole = false;
  process.stderr.write = ((...args: [Any, Any?, Any?]) => {
    const [chunk, encoding] = args;
    if (!inConsole) {
      const text =
        typeof chunk === "string"
          ? chunk
          : Buffer.from(chunk).toString(
              typeof encoding === "string"
                ? (encoding as BufferEncoding)
                : "utf8",
            );
      emit(text);
    }
    return (originalWrite as Any).apply(process.stderr, args);
  }) as typeof process.stderr.write;
  const captureConsole =
    (original: (...args: Any[]) => void) =>
    (...args: Any[]) => {
      emit(
        `${args
          .map((a) =>
            typeof a === "string"
              ? a
              : a instanceof Error
                ? a.message
                : String(a),
          )
          .join(" ")}\n`,
      );
      inConsole = true;
      try {
        original.apply(console, args);
      } finally {
        inConsole = false;
      }
    };
  console.warn = captureConsole(originalWarn);
  console.error = captureConsole(originalError);
  return () => {
    if (buffered.length > 0) onLine(buffered);
    process.stderr.write = originalWrite;
    console.warn = originalWarn;
    console.error = originalError;
  };
};

/**
 * Runs `body` over `CoreLive` on a fresh store in a temp KB_HOME, with a TestClock at T0.
 * The body also gets the test's own SqlClient (for `rawSql`) and the `Handle`.
 */
export const withCore = async <A, E>(
  body: Effect.Effect<A, E, Any>,
  opts: WithCoreOptions = {},
): Promise<A> => {
  const kb = tmpKbHome(opts.env);
  const core = await loadCore();
  const stopCapture = opts.onWarning
    ? captureWarnings(opts.onWarning)
    : undefined;
  try {
    if (
      (opts.expectedVersion !== undefined || opts.fault !== undefined) &&
      !core?.CoreLiveWith
    )
      throw new Error(
        "test helper not built yet: CoreLiveWith expectedVersion/faults options",
      );
    if (opts.fault !== undefined && !core?.Faults)
      throw new Error("test helper not built yet: core Faults service");
    mkdirSync(kb.home, { recursive: true });
    if (opts.file !== undefined) copyFileSync(opts.file, kb.file);
    const handle = Layer.succeed(Handle, { kb, core: core !== undefined });
    const clock = TestClock.layer();
    let layer: Any;
    if (core) {
      let coreLayer: Layer.Layer<Any, Any, Any>;
      if (opts.expectedVersion !== undefined || opts.fault !== undefined) {
        const spec = opts.fault;
        const faults =
          spec === undefined
            ? undefined
            : typeof spec === "string"
              ? withFault(spec)
              : "gate" in spec
                ? withFault(spec.point, { gate: spec.gate })
                : withFault(
                    spec.point,
                    spec.nth === undefined ? {} : { nth: spec.nth },
                  );
        coreLayer = core.CoreLiveWith({
          ...(opts.expectedVersion !== undefined
            ? { expectedVersion: opts.expectedVersion }
            : {}),
          ...(faults === undefined ? {} : { faults }),
        });
      } else {
        coreLayer = core.CoreLive;
      }
      const base = coreLayer.pipe(Layer.provide(BunServices.layer));
      // The test's own connection opens after the core has created the store.
      const own = SqliteLive(kb.file).pipe(Layer.provide(base));
      layer = Layer.mergeAll(base, own, handle, clock);
    } else {
      const own = Layer.effectDiscard(migrate).pipe(
        Layer.provideMerge(SqliteLive(kb.file)),
      );
      layer = Layer.mergeAll(own, handle, clock);
    }
    return await Effect.runPromise(
      Effect.scoped(
        Effect.andThen(setClock(opts.clock ?? T0), body).pipe(
          Effect.provide(layer),
        ),
      ) as Effect.Effect<A, never>,
    );
  } finally {
    stopCapture?.();
    try {
      opts.beforeRestore?.(kb);
    } finally {
      kb.restore();
    }
  }
};

// ---------------------------------------------------------------------------
// Seeds. Services when the core exists, raw queries otherwise.
// ---------------------------------------------------------------------------

const raw = Effect.fn("seed.raw")(function* (
  board: string,
  name: string,
  tickets: { title: string; column: string }[],
) {
  yield* effect(createBoard, { id: board, name, created: T0 });
  yield* effect(insertDefaultColumns, { board_id: board });
  yield* effect(insertDefaultReltypes, { board_id: board });
  for (const t of tickets) {
    const n = yield* effect(nextTicketNumber, { id: board });
    const number = n?.next_number ?? 0;
    const id = `${board}-${number}`;
    yield* effect(createTicket, {
      id,
      board_id: board,
      number,
      title: t.title,
      column_id: t.column,
      rank: String.fromCharCode(96 + number),
      now: T0,
    });
    yield* effect(insertTicketBody, { ticket_id: id, body: "" });
  }
});

const F2_TICKETS = [
  { title: "One", column: "backlog" },
  { title: "Two", column: "todo" },
  { title: "Three", column: "todo" },
  { title: "Four", column: "in-progress" },
];

const viaServices = Effect.fn("seed.services")(function* (
  name: string,
  tickets: { title: string; column: string }[],
) {
  const core = (yield* Effect.promise(loadCore)) as Any;
  const boards = yield* core.Boards;
  const tix = yield* core.Tickets;
  const board = yield* boards.create({ name });
  const lastInColumn: Record<string, string> = {};
  for (const t of tickets) {
    const after = lastInColumn[t.column];
    const created = yield* tix.create({
      board: board.board_id,
      title: t.title,
      column: t.column,
      ...(after === undefined ? {} : { after }),
    });
    lastInColumn[t.column] = created.id;
  }
});

const seedBoardWith = (
  board: string,
  name: string,
  tickets: { title: string; column: string }[],
) =>
  Effect.gen(function* () {
    const h = yield* Handle;
    if (h.core) yield* viaServices(name, tickets);
    else yield* raw(board, name, tickets);
    return h;
  });

/** F1: board `Learning Platform FE` (LPF1) with default columns and reltypes. */
export const seedF1 = () => seedBoardWith("LPF1", "Learning Platform FE", []);

/** F2: F1 plus LPF1-1 (backlog), LPF1-2, LPF1-3 (todo), LPF1-4 (in-progress). */
export const seedF2 = () =>
  seedBoardWith("LPF1", "Learning Platform FE", F2_TICKETS);

/** F3: F2 plus board `Ops Team` (OT1) with OT1-1 in backlog. */
export const seedF3 = () =>
  Effect.gen(function* () {
    const h = yield* seedF2();
    yield* seedBoardWith("OT1", "Ops Team", [
      { title: "Ops one", column: "backlog" },
    ]);
    return h;
  });

/** Bulk-creates `n` tickets in one transaction (raw), ranks in creation order, for paging and perf tests.
 *  Returns the created ticket IDs in board order (column order, then rank).
 *  New shape: seedMany(board, n, { columns?, column?, body?, store? })
 *  Old shape: seedMany(n, { board?, columns?, column?, body?, store? }) (compat)
 *
 *  When `store` is provided (a KbHome-like object with a `file` path), seeds
 *  against that store's sqlite file and returns a Promise of the IDs. Otherwise
 *  returns an Effect for use inside `withCore`/Effect.gen.
 *
 *  Note: `columns` are filled in the order given (contiguous chunks), so callers
 *  must pass them in board display order when board-order IDs matter.
 */
export const seedMany = (
  boardOrN: string | number,
  nOrOpts:
    | number
    | {
        board?: string;
        column?: string;
        columns?: string[];
        body?: string;
        store?: unknown;
      } = {},
  maybeOpts: {
    column?: string;
    columns?: string[];
    body?: string;
    store?: unknown;
  } = {},
  // biome-ignore lint/suspicious/noExplicitAny: dual Effect/Promise return for core and adapter callers
): any => {
  let board: string;
  let n: number;
  let opts: {
    column?: string;
    columns?: string[];
    body?: string;
    store?: unknown;
  };
  if (typeof boardOrN === "number") {
    n = boardOrN;
    const o = (nOrOpts ?? {}) as {
      board?: string;
      column?: string;
      columns?: string[];
      body?: string;
      store?: unknown;
    };
    board = o.board ?? "LPF1";
    opts = o;
  } else {
    board = boardOrN;
    n = nOrOpts as number;
    opts = maybeOpts ?? {};
  }
  const columns =
    opts.columns && opts.columns.length > 0
      ? opts.columns
      : [opts.column ?? "todo"];
  const effect = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const ids: string[] = [];
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const start =
          (yield* sql.unsafe<{ next_number: number }>(
            "select next_number from boards where id = ?",
            [board],
          ))[0]?.next_number ?? 0;
        // Distribute evenly across columns in the given order (contiguous chunks)
        // so returned IDs are in board order (column position, then rank).
        const base = Math.floor(n / columns.length);
        let extra = n % columns.length;
        let created = 0;
        for (const column of columns) {
          const count = base + (extra > 0 ? 1 : 0);
          if (extra > 0) extra--;
          for (let j = 0; j < count; j++) {
            created++;
            const number = start + created;
            const id = `${board}-${number}`;
            // Fixed-width base-36 rank keeps text order equal to creation order.
            const rank = `m${number.toString(36).padStart(6, "0")}`;
            yield* sql.unsafe(
              "insert into tickets (id, board_id, number, title, column_id, rank, created, updated) values (?, ?, ?, ?, ?, ?, ?, ?)",
              [id, board, number, `Ticket ${number}`, column, rank, T0, T0],
            );
            yield* sql.unsafe(
              "insert into ticket_bodies (ticket_id, body) values (?, ?)",
              [id, opts.body ?? ""],
            );
            ids.push(id);
          }
        }
        yield* sql.unsafe("update boards set next_number = ? where id = ?", [
          start + n,
          board,
        ]);
      }),
    );
    return ids;
  });

  const store = opts.store as { file?: unknown } | undefined;
  if (store && typeof store.file === "string") {
    return Effect.runPromise(
      Effect.gen(function* () {
        yield* migrate;
        return yield* effect;
      }).pipe(Effect.provide(SqliteLive(store.file))) as Effect.Effect<
        string[],
        never
      >,
    );
  }
  return effect;
};

/** One tag, one link, one claim, one body and two log rows on a board (needs two tickets: its first two). */
export const seedExtras = (board: string) =>
  Effect.gen(function* () {
    const a = `${board}-1`;
    const b = `${board}-2`;
    const have = (yield* (yield* SqlClient.SqlClient).unsafe<{ n: number }>(
      "select count(*) as n from tickets where id = ?",
      [b],
    ))[0]?.n;
    if (!have) yield* newTicket(board, "Extra", "backlog");
    yield* effect(addTag, { board_id: board, ticket_id: a, tag: "auth" });
    yield* effect(addLink, { from_id: a, type: "relates-to", to_id: b });
    yield* effect(claimTicket, { ticket_id: a, holder: "agent-a", now: T0 });
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe("update ticket_bodies set body = ? where ticket_id = ?", [
      "body text",
      a,
    ]);
    for (const action of ["claim", "release"])
      yield* effect(appendClaimLog, {
        ticket_id: a,
        action,
        holder: "agent-a",
        performed_by: "agent-a",
        at: T0,
      });
  });

/** Claims a ticket through the service (default holder `agent-a`). */
export const claimAs = (ticket: string, holder = "agent-a") =>
  Effect.gen(function* () {
    const core = (yield* Effect.promise(loadCore)) as Any;
    if (!core)
      return yield* effect(claimTicket, { ticket_id: ticket, holder, now: T0 });
    const claims = yield* core.Claims;
    return yield* claims.claim({ id: ticket, holder });
  });

/** The TestClock's now as `YYYY-MM-DDTHH:MM:SSZ`. */
export const nowIso = Effect.map(Clock.currentTimeMillis, (ms) =>
  new Date(ms).toISOString().replace(".000Z", "Z"),
);

/** Creates one ticket through `Tickets.create`, or by raw insert stamped with the clock when the core is not built. */
export const newTicket = (board: string, title: string, column = "todo") =>
  Effect.gen(function* () {
    const h = yield* Handle;
    if (h.core) {
      const core = (yield* Effect.promise(loadCore)) as Any;
      const tix = yield* core.Tickets;
      return (yield* tix.create({ board, title, column })).id as string;
    }
    const now = yield* nowIso;
    const n = yield* effect(nextTicketNumber, { id: board });
    const number = n?.next_number ?? 0;
    const id = `${board}-${number}`;
    yield* effect(createTicket, {
      id,
      board_id: board,
      number,
      title,
      column_id: column,
      rank: String.fromCharCode(96 + number),
      now,
    });
    yield* effect(insertTicketBody, { ticket_id: id, body: "" });
    return id;
  });

/** Adds a column through `Boards.addColumn`, or by raw insert when the core is not built. */
export const addColumnVia = (
  board: string,
  name: string,
  flags: { auto_release?: boolean } = {},
) =>
  Effect.gen(function* () {
    const h = yield* Handle;
    if (h.core) {
      const core = (yield* Effect.promise(loadCore)) as Any;
      const boards = yield* core.Boards;
      return yield* boards.addColumn({ board, name, ...flags });
    }
    const sql = yield* SqlClient.SqlClient;
    const pos =
      (yield* sql.unsafe<{ p: number }>(
        "select coalesce(max(position), -1) + 1 as p from columns where board_id = ?",
        [board],
      ))[0]?.p ?? 0;
    yield* effect(insertColumn, {
      board_id: board,
      id: name.toLowerCase().replace(/\s+/g, "-"),
      name,
      position: pos,
      auto_release: flags.auto_release ? 1 : 0,
    });
  });

/** Deletes a board through `Boards.delete`, or by raw delete (cascade plus claim log) when the core is not built. */
export const deleteBoardVia = (board: string) =>
  Effect.gen(function* () {
    const h = yield* Handle;
    if (h.core) {
      const core = (yield* Effect.promise(loadCore)) as Any;
      const boards = yield* core.Boards;
      return yield* boards.delete({ board });
    }
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe("delete from claim_log where ticket_id like ?", [
      `${board}-%`,
    ]);
    yield* sql.unsafe("delete from boards where id = ?", [board]);
  });
