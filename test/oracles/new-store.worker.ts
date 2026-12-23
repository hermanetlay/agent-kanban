/**
 * One process of `new-store.oracle.ts`. When told to, it opens the store, makes
 * its commands and sends the answers back. It holds no laws.
 */
import { Effect, Layer, Logger, ManagedRuntime } from "effect";
import { Statement } from "effect/sql";
import { Boards, BoardsLive } from "../../src/core/boards.ts";
import { ClaimsLive } from "../../src/core/claims.ts";
import { DbLive } from "../../src/core/db.ts";
import { FaultsNoop } from "../../src/core/faults.ts";
import { LinksLive } from "../../src/core/links.ts";
import { StoreLiveWith } from "../../src/core/store.ts";
import { Tickets, TicketsLive } from "../../src/core/tickets.ts";
import type { FirstCommand } from "./new-store.oracle.ts";
import type { Refusal, Run } from "./world.ts";

const command = (c: FirstCommand): Run<unknown> =>
  Effect.gen(function* () {
    const boards = yield* Boards;
    switch (c.kind) {
      case "board":
        return (yield* boards.create({ name: c.name })).board_id;
      case "boards":
        return (yield* boards.list()).map((b) => `${b.id} ${b.name}`).sort();
      case "ticket":
        return (yield* (yield* Tickets).create({ title: "New" })).id;
    }
  });

/**
 * Stays a moment in each step of the startup and before each statement, so that
 * the others get in its way.
 */
const pause = Effect.sync(() => Bun.sleepSync(2));
const store = StoreLiveWith({ trace: () => pause });
const slow = Layer.succeed(Statement.CurrentTransformer, (statement) =>
  Effect.as(pause, statement),
);

const send = (message: unknown) => process.send?.(message);

const refusal = (e: unknown): string => {
  const { code, _tag } = e as Partial<Refusal>;
  return `refused: ${code ?? _tag ?? String(e)}`;
};

process.on(
  "message",
  async (m: {
    readonly home: string;
    readonly commands?: readonly FirstCommand[];
  }) => {
    if (m.commands === undefined) return;
    process.env.KB_HOME = m.home;
    // Lazy: the store is opened by the first command, after the start.
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(
        BoardsLive,
        TicketsLive,
        ClaimsLive,
        LinksLive,
        DbLive,
        FaultsNoop,
      ).pipe(
        Layer.provideMerge(store),
        Layer.provideMerge(slow),
        Layer.provideMerge(Logger.layer([])),
      ) as Layer.Layer<unknown, unknown>,
    );
    send("ready");
    const at = await new Promise<number>((go) => process.once("message", go));
    // All processes leave this loop together.
    while (Date.now() < at);
    const answers: unknown[] = [];
    for (const c of m.commands)
      answers.push(await runtime.runPromise(command(c)).catch(refusal));
    await runtime.dispose().catch(() => {});
    send({ answers });
  },
);
send("up");
