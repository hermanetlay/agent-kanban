import { Clock, Effect } from "effect";

/** The current Clock time as `YYYY-MM-DDTHH:MM:SSZ`. */
export const nowIso: Effect.Effect<string> = Effect.map(
  Clock.currentTimeMillis,
  (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"),
);
