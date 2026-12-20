import { Effect } from "effect";
import { NotImplemented } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub, shapes pinned in Phase 2
type Any = any;

/** Pure markdown view <-> text conversion (RFC-0002 §5). Phase 2 implements; Phase 11 wires Tickets. */
export const Markdown = {
  parse: (_text: string): Effect.Effect<Any, Any, never> =>
    Effect.die(new NotImplemented("Markdown.parse")),
  parseCreate: (_text: string): Effect.Effect<Any, Any, never> =>
    Effect.die(new NotImplemented("Markdown.parseCreate")),
  write: (_view: Any): string => {
    throw new NotImplemented("Markdown.write");
  },
  template: (_input: Any): string => {
    throw new NotImplemented("Markdown.template");
  },
};
