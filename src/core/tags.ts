import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub
type Any = any;
type M = (input: Any) => Effect.Effect<Any, Any, Any>;

export interface TagsShape {
  list: M;
  rename: M;
  merge: M;
}

/** Tags (RFC-0003 §2). Phase 7 implements. */
export class Tags extends Context.Service<Tags, TagsShape>()("kb/Tags") {}

const stub = (name: string): M =>
  ((_input: Any) => todo(`Tags.${name}`)()) as M;

export const TagsLive: Layer.Layer<Tags> = Layer.succeed(Tags, {
  list: stub("list"),
  rename: stub("rename"),
  merge: stub("merge"),
});
