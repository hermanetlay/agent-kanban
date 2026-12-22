// The tool definition every MCP tool uses (plan §4.3).
import type { Effect, Schema } from "effect";
import type { KanbanClientShape } from "../../client/index.ts";

// biome-ignore lint/suspicious/noExplicitAny: the error and requirement channels stay open until the tool runs
export type ToolEffect<A> = Effect.Effect<A, any, any>;
// biome-ignore lint/suspicious/noExplicitAny: tool errors are caught into results by callTool
export type ToolOpenEffect<A> = Effect.Effect<A, any>;

export interface ToolCtx {
  readonly env: Record<string, string | undefined>;
  /** Run `f` with the per-call client, carrying the run env to the core (plan §4.4). */
  readonly use: <A>(
    f: (client: KanbanClientShape) => ToolEffect<A>,
  ) => ToolOpenEffect<A>;
}

export interface ToolDef<I> {
  /** snake_case, the contract operation name (plan §4.6). */
  readonly name: string;
  /** Written for an agent: what it does, then when to use it. */
  readonly description: string;
  readonly input: Schema.Schema<I>;
  readonly run: (args: I, ctx: ToolCtx) => ToolEffect<unknown>;
  /** One line, no newline (plan §4.8). */
  // biome-ignore lint/suspicious/noExplicitAny: each tool narrows its own result shape
  readonly summary: (result: any) => string;
}

export const defineTool = <I>(def: ToolDef<I>): ToolDef<I> => def;
