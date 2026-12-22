// MCP adapter on effect/ai (RFC-0006, plan §4.1).

import { Effect, Exit, Layer, Scope } from "effect";
import { McpProtocol, McpServer, McpTest } from "effect/ai";
import type { KanbanClient } from "../../client/index.ts";
import { KanbanClientLive } from "../../client/index.ts";
import { registrationFor } from "./server.ts";

export { type McpToolContract, toolInputSchema, tools } from "./contract.ts";

export interface McpOptions {
  /** KB_BOARD, KB_AGENT, KB_HOME and the other store variables; replaces process.env. */
  env: Record<string, string | undefined>;
  /** Replaces KanbanClientLive (the unexpected-error test). */
  client?: Layer.Layer<KanbanClient, unknown, never> | undefined;
  /** Diagnostics; defaults to process.stderr.write. */
  stderr?: (text: string) => void;
}

export interface McpHandle {
  listTools(): Promise<
    { name: string; description?: string; inputSchema?: unknown }[]
  >;
  callTool(
    name: string,
    args?: Record<string, unknown>,
  ): Promise<{
    isError?: boolean;
    content: { type: string; text: string }[];
    structuredContent?: unknown;
  }>;
  close(): Promise<void>;
}

const defaultStderr = (text: string): void => {
  process.stderr.write(text);
};

export const startTest = async (options: McpOptions): Promise<McpHandle> => {
  const scope = Scope.makeUnsafe();
  const registration = registrationFor({
    env: options.env,
    client: options.client ?? KanbanClientLive,
    stderr: options.stderr ?? defaultStderr,
  });
  const program = McpTest.makeClient(registration, {
    protocols: [McpProtocol.v2025_11_25],
  });
  const client = await Effect.runPromise(
    Effect.provideService(program, Scope.Scope, scope),
  );
  return {
    listTools: async () => {
      const result = await Effect.runPromise(client.listTools());
      return result.tools.map((t) => ({
        name: t.name,
        ...(t.description !== undefined ? { description: t.description } : {}),
        inputSchema: t.inputSchema,
      }));
    },
    callTool: async (name, args) => {
      const exit = await Effect.runPromiseExit(
        client.callTool({ name, arguments: args ?? {} }),
      );
      if (Exit.isFailure(exit)) {
        return {
          isError: true,
          content: [{ type: "text", text: `Unknown tool ${name}` }],
        };
      }
      const result = exit.value;
      return {
        ...(result.isError !== undefined ? { isError: result.isError } : {}),
        content: result.content.map((c) => ({
          type: c.type,
          text: c.type === "text" ? c.text : "",
        })),
        ...(result.structuredContent !== undefined
          ? { structuredContent: result.structuredContent }
          : {}),
      };
    },
    close: async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void));
    },
  };
};

/**
 * `kb mcp`: serve MCP over stdio until the client closes stdin.
 * Stdout carries protocol messages only; diagnostics go to stderr.
 */
export const runStdio = (options: McpOptions) =>
  Layer.launch(
    McpServer.layerStdio({
      name: "kb",
      version: "0.0.0",
      protocols: [McpProtocol.v2025_11_25],
      onStdinEnd: "interrupt",
      registrations: registrationFor({
        env: options.env,
        client: options.client ?? KanbanClientLive,
        stderr: options.stderr ?? defaultStderr,
      }),
    }),
  );
