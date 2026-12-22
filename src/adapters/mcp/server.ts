// Builds the MCP server registration from the ToolDef list (plan §4.3).

import type { Layer } from "effect";
import { Cause, Effect, Exit, Schema } from "effect";
import { McpSchema, McpServer } from "effect/ai";
import { KanbanClient, type KanbanClientShape } from "../../client/index.ts";
import { withStoreEnv } from "../../client/store-env.ts";
import { ToolInputError } from "./env.ts";
import { errorResult } from "./errors.ts";
import type { ToolCtx, ToolDef } from "./tool.ts";
import { boardTools } from "./tools/boards.ts";
import { claimTools } from "./tools/claims.ts";
import { columnTools } from "./tools/columns.ts";
import { linkTools } from "./tools/links.ts";
import { tagTools } from "./tools/tags.ts";
import { ticketTools } from "./tools/tickets.ts";

export interface ServerDeps {
  readonly env: Record<string, string | undefined>;
  readonly client: Layer.Layer<KanbanClient, unknown, never>;
  readonly stderr: (text: string) => void;
}

// biome-ignore lint/suspicious/noExplicitAny: tools have different input types in one list
export const allTools = (): ToolDef<any>[] => [
  ...boardTools,
  ...columnTools,
  ...ticketTools,
  ...claimTools,
  ...linkTools,
  ...tagTools,
];

const jsonSchemaOf = (
  schema: Schema.Schema<unknown>,
): Record<string, unknown> => {
  // biome-ignore lint/suspicious/noExplicitAny: the JSON Schema helper takes the constraint
  const doc = Schema.toJsonSchemaDocument(schema as Schema.Schema<any>);
  return {
    ...(doc.schema as Record<string, unknown>),
    additionalProperties: false,
  };
};

// biome-ignore lint/suspicious/noExplicitAny: tools have different input types in one list
const toMcpTool = (tool: ToolDef<any>): McpSchema.Tool =>
  new McpSchema.Tool({
    name: tool.name,
    description: tool.description,
    inputSchema: jsonSchemaOf(tool.input),
  });

const causeMessage = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause);
  const raw =
    error instanceof Error && error.message !== ""
      ? error.message
      : String(error);
  return raw.replace(/\s*\n\s*/g, " ").trim();
};

const makeCtx = (deps: ServerDeps): ToolCtx => ({
  env: deps.env,
  // biome-ignore lint/suspicious/noExplicitAny: the error and requirement channels stay open for tool handlers
  use: <A>(f: (client: KanbanClientShape) => Effect.Effect<A, any, any>) =>
    withStoreEnv(
      deps.env,
      () =>
        Effect.gen(function* () {
          const client = yield* KanbanClient;
          return yield* f(client);
        }).pipe(Effect.provide(deps.client)),
      // biome-ignore lint/suspicious/noExplicitAny: tool errors are caught into results by callTool
    ) as Effect.Effect<A, any>,
});

const callTool = (
  // biome-ignore lint/suspicious/noExplicitAny: tools have different input types in one list
  tools: ToolDef<any>[],
  ctx: ToolCtx,
  name: string,
  payload: Readonly<Record<string, unknown>>,
  stderr: (text: string) => void,
): Effect.Effect<McpSchema.CallToolResult, Cause.NoSuchElementError, never> =>
  Effect.gen(function* () {
    const tool = tools.find((t) => t.name === name);
    if (tool === undefined) {
      return yield* new Cause.NoSuchElementError(`Unknown tool ${name}`);
    }
    const decoded = yield* Effect.exit(
      Schema.decodeUnknownEffect(tool.input, {
        onExcessProperty: "error",
      })(payload),
    );
    if (Exit.isFailure(decoded)) {
      return new McpSchema.CallToolResult(
        errorResult(new ToolInputError(causeMessage(decoded.cause)), stderr),
      );
    }
    const { run } = tool;
    const ran = yield* Effect.exit(
      Effect.suspend(() => run(decoded.value, ctx)),
    );
    if (Exit.isFailure(ran)) {
      return new McpSchema.CallToolResult(
        errorResult(Cause.squash(ran.cause), stderr),
      );
    }
    const result = ran.value;
    return new McpSchema.CallToolResult({
      content: [{ type: "text", text: tool.summary(result) }],
      structuredContent: result,
      isError: false,
    });
  }) as unknown as Effect.Effect<
    McpSchema.CallToolResult,
    Cause.NoSuchElementError,
    never
  >;

export const registrationFor = (deps: ServerDeps) => {
  const tools = allTools();
  const ctx = makeCtx(deps);
  return McpServer.toolSource({
    list: Effect.succeed(tools.map(toMcpTool)),
    call: (name, payload) => callTool(tools, ctx, name, payload, deps.stderr),
  });
};
