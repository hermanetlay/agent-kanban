// Assumed API: `StoreLiveWith({ trace })` calls `trace(step)` (an Effect) at each startup step.
import { describe, expect, test } from "bun:test";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { loadCore, tmpKbHome } from "../support/index.ts";

describe("startup order", () => {
  test("TC-REL-007 startup order", async () => {
    const core = await loadCore();
    expect(core?.StoreLiveWith).toBeDefined();
    const kb = tmpKbHome();
    try {
      const events: string[] = [];
      const layer = core
        .StoreLiveWith({
          trace: (step: string) =>
            Effect.sync(() => {
              events.push(step);
            }),
        })
        .pipe(Layer.provide(BunServices.layer));
      await Effect.runPromise(Effect.scoped(Layer.build(layer)));
      expect(events).toEqual([
        "resolve-dir",
        "load-sqlite",
        "sqlite-version-check",
        "open-client",
        "fk-pragma",
        "create-store",
        "version-check",
      ]);
    } finally {
      kb.restore();
    }
  });
});
