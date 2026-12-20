import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub; named shapes pinned by the implementing phase
type Any = any;
type M = (input: Any) => Effect.Effect<Any, Any, Any>;

export interface TicketsShape {
  create: M;
  get: M;
  update: M;
  move: M;
  archive: M;
  purge: M;
  createFromMarkdown: M;
  updateFromMarkdown: M;
  export: M;
}

/** Tickets (RFC-0003 §2). Phases 6 and 11 implement. */
export class Tickets extends Context.Service<Tickets, TicketsShape>()(
  "kb/Tickets",
) {}

const stub = (name: string): M =>
  ((_input: Any) => todo(`Tickets.${name}`)()) as M;

export const TicketsLive: Layer.Layer<Tickets> = Layer.succeed(Tickets, {
  create: stub("create"),
  get: stub("get"),
  update: stub("update"),
  move: stub("move"),
  archive: stub("archive"),
  purge: stub("purge"),
  createFromMarkdown: stub("createFromMarkdown"),
  updateFromMarkdown: stub("updateFromMarkdown"),
  export: stub("export"),
});
