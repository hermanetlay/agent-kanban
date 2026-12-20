// biome-ignore-all lint/suspicious/noExplicitAny: withTui provides the Effect layers
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { dbSnapshot, rawSql, seedF2, withTui } from "../../support/index.ts";

// Expected harness shape (plan section 1.2, to be defined once in withTui).
// withTui runs the body Effect with the store layers, TestClock and a TUI
// handle over the same seeded store; the handle's actions return Effects and
// its getters read the recorded state synchronously.
interface TuiHarness {
  start: () => Effect.Effect<void>;
  state: () => { status: string };
  exitRequest: () => { code: number; error: string } | undefined;
  calls: () => { operation: string }[];
}

const runTui = withTui as unknown as <A, E>(
  body: (tui: TuiHarness) => Effect.Effect<A, E, any>,
) => Promise<A>;

describe("TUI version check", () => {
  test.each([
    [0, "schema_outdated", 30],
    [2, "schema_too_new", 31],
  ])(
    "TC-VER-011 The TUI reports a schema mismatch (user_version %i)",
    async (v, code, exit) => {
      await runTui((tui) =>
        Effect.gen(function* () {
          yield* seedF2();
          yield* rawSql(`PRAGMA user_version = ${v}`);
          const before = yield* dbSnapshot();
          yield* tui.start();
          const state = tui.state();
          expect(state.status).toMatch(new RegExp(`\\b${v}\\b`));
          expect(state.status).toMatch(/\b1\b/);
          expect(tui.exitRequest()).toEqual({ code: exit, error: code });
          const calls = tui.calls().map((c) => c.operation);
          expect(calls.length).toBeGreaterThan(0);
          expect(calls.every((c) => c === "schemaStatus")).toBe(true);
          expect(yield* dbSnapshot()).toEqual(before);
        }),
      );
    },
  );
});
