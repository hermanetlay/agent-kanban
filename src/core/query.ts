import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub
type Any = any;
type M = (input: Any) => Effect.Effect<Any, Any, Any>;

export interface QueryShape {
  list: M;
  nextTicket: M;
}

/** Query: list and next-ticket selection (RFC-0003 §2). Phase 10 implements. */
export class Query extends Context.Service<Query, QueryShape>()("kb/Query") {}

const stub = (name: string): M =>
  ((_input: Any) => todo(`Query.${name}`)()) as M;

export const QueryLive: Layer.Layer<Query> = Layer.succeed(Query, {
  list: stub("list"),
  nextTicket: stub("nextTicket"),
});
