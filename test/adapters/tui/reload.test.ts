import { expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { seedF2, withTui } from "../../support/index.ts";

test("TC-CHG-003 the TUI reloads after its own writes", () =>
  Effect.runPromise(
    withTui(
      Effect.fn(function* (tui) {
        yield* seedF2();
        yield* tui.load();
        const before = tui.reloads();
        // Move LPF1-1 one column right (H/L) through the real client.
        yield* tui.dispatch({ key: "L" });
        yield* TestClock.adjust("1 second");
        expect(tui.reloads() - before).toBe(1);
        // The reload came from the action, not from Changes.
        expect(tui.lastReloadCause()).toBe("action");
        expect(tui.changesSignals()).toBe(0);
      }),
    ) as Effect.Effect<void>,
  ));
