import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub
type Any = any;
type M = (input: Any) => Effect.Effect<Any, Any, Any>;

export interface ClaimsShape {
  claim: M;
  release: M;
  releaseBoard: M;
  history: M;
}

/** Claims and the claim log (RFC-0003 §2). Phase 9 implements. */
export class Claims extends Context.Service<Claims, ClaimsShape>()(
  "kb/Claims",
) {}

const stub = (name: string): M =>
  ((_input: Any) => todo(`Claims.${name}`)()) as M;

export const ClaimsLive: Layer.Layer<Claims> = Layer.succeed(Claims, {
  claim: stub("claim"),
  release: stub("release"),
  releaseBoard: stub("releaseBoard"),
  history: stub("history"),
});
