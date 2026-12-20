// biome-ignore-all lint/suspicious/noExplicitAny: Phase-0 stub file
import { Context, Layer, Stream } from "effect";

type Any = any;

export interface ChangesShape {
  stream: Stream.Stream<Any, Any, Any>;
  sql: Any;
}

/** Change notifications over a second read-only connection (RFC-0003 §2). Phase 13 implements. */
export class Changes extends Context.Service<Changes, ChangesShape>()(
  "kb/Changes",
) {}

export const ChangesLive: Layer.Layer<Changes, never, never> = Layer.succeed(
  Changes,
  {
    stream: Stream.die(new Error("not implemented: Changes.stream")) as Any,
    sql: undefined as Any,
  },
);
