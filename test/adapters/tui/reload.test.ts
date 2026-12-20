// biome-ignore-all lint/suspicious/noExplicitAny: withTui provides the Effect layers
import { expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { seedF2, withTui } from "../../support/index.ts";

// Expected harness shape (plan section 1.2, to be defined once in withTui).
// withTui runs the body Effect with the store layers, TestClock and a TUI
// handle over the same seeded store; keys go through the action queue and
// the reload counter/cause include both action reloads and Changes signals.
interface TuiHarness {
  load: () => Effect.Effect<void>;
  press: (key: string) => Effect.Effect<void>;
  reloads: () => number;
  lastReloadCause: () => string;
  changesSignals: () => number;
}

const runTui = withTui as unknown as <A, E>(
  body: (tui: TuiHarness) => Effect.Effect<A, E, any>,
) => Promise<A>;

test("TC-CHG-003 the TUI reloads after its own writes", async () => {
  await runTui((tui) =>
    Effect.gen(function* () {
      yield* seedF2();
      yield* tui.load();
      const before = tui.reloads();
      // Move LPF1-1 one column right (H/L) through the real client.
      yield* tui.press("L");
      yield* TestClock.adjust("1 second");
      expect(tui.reloads() - before).toBe(1);
      // The reload came from the action, not from Changes.
      expect(tui.lastReloadCause()).toBe("action");
      expect(tui.changesSignals()).toBe(0);
    }),
  );
});
