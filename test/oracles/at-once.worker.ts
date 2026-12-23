/**
 * One process of `at-once.oracle.ts`. It opens a store, makes its calls as fast
 * as it can when told to, and sends the answers back. It holds no laws.
 */
import { Effect, Layer, Logger, ManagedRuntime } from "effect";
import { Claims } from "../../src/core/claims.ts";
import { Faults } from "../../src/core/faults.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { Links } from "../../src/core/links.ts";
import { Tickets } from "../../src/core/tickets.ts";
import type { AtOnceCall } from "./at-once.oracle.ts";
import type { Refusal, Run } from "./world.ts";

const call = (c: AtOnceCall): Run<unknown> =>
  Effect.gen(function* () {
    const tickets = yield* Tickets;
    const claims = yield* Claims;
    const id = `OB1-${c.ticket + 1}`;
    switch (c.kind) {
      case "create":
        return (yield* tickets.create({ title: "New", column: c.column })).id;
      case "move":
        return (yield* tickets.move({ id, column: c.column })).column;
      case "claim":
        return (yield* claims.claim({ id, holder: c.holder })).holder;
      case "release":
        return (yield* claims.release({ id, holder: c.holder })).holder;
      case "edit":
        return (yield* tickets.update({ id, tags_add: [c.holder] })).rev;
      case "archive":
        return (yield* tickets.archive({ id })).archived;
      case "link":
        yield* (yield* Links).link({
          from: id,
          type: "blocks",
          to: `OB1-${c.other + 1}`,
        });
        return "linked";
    }
  });

/** Stays a moment inside each transaction, so that the others get in its way. */
const slow = Layer.succeed(Faults, {
  check: () => Effect.sync(() => Bun.sleepSync(1)),
});

const send = (message: unknown) => process.send?.(message);

process.on(
  "message",
  async (m: { readonly home: string; readonly calls?: AtOnceCall[] }) => {
    if (m.calls === undefined) return;
    process.env.KB_HOME = m.home;
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(
        CoreLiveWith({ faults: slow }) as Layer.Layer<unknown>,
        Logger.layer([]),
      ),
    );
    // Opens the store before the start, so that only the calls race.
    await runtime.runPromise(Effect.void);
    send("ready");
    await new Promise((go) => process.once("message", go));
    const answers: unknown[] = [];
    for (const c of m.calls)
      answers.push(
        await runtime.runPromise(
          Effect.match(call(c), {
            onSuccess: (value): unknown => value,
            onFailure: (e: Refusal) => `refused: ${e.code ?? e._tag}`,
          }),
        ),
      );
    await runtime.dispose();
    send({ answers });
  },
);
send("up");
