import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub
type Any = any;
type M = (input: Any) => Effect.Effect<Any, Any, Any>;

export interface LinksShape {
  link: M;
  unlink: M;
}

/** Ticket links (RFC-0003 §2). Phase 8 implements. */
export class Links extends Context.Service<Links, LinksShape>()("kb/Links") {}

const stub = (name: string): M =>
  ((_input: Any) => todo(`Links.${name}`)()) as M;

export const LinksLive: Layer.Layer<Links> = Layer.succeed(Links, {
  link: stub("link"),
  unlink: stub("unlink"),
});
