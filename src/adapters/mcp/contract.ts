// The adapter's view of the contract (RFC-0006 §5; OQ-46): the tool list with each tool's input
// and output Schema, and the one test-only export, `toolInputSchema`. A tool's input is the
// contract's input Schema itself, not a copy, so the CLI and MCP cannot drift apart.
import { Schema } from "effect";
import {
  type OperationName,
  operations,
  toolNameOf,
} from "../../client/operations.ts";
import { allTools } from "./server.ts";

// Tools whose result is not the client's result as it is (plan §4.6).
const reshaped: Record<string, Schema.Schema<unknown>> = {
  release_board_claims: Schema.Struct({
    released: operations.releaseBoardClaims.output,
  }),
  reorder_column: operations.addColumn.output,
  get_claim_history: Schema.Struct({
    entries: operations.getClaimHistory.output,
  }),
  unlink_tickets: Schema.Struct({ ok: Schema.Literal(true) }),
  delete_tag: Schema.Struct({
    tag: Schema.String,
    tickets: operations.deleteTag.output,
  }),
};

const operationOf = (toolName: string): OperationName | undefined =>
  (Object.keys(operations) as OperationName[]).find(
    (name) => toolNameOf(name) === toolName,
  );

export interface McpToolContract {
  readonly name: string;
  readonly input: Schema.Schema<unknown>;
  readonly output: Schema.Schema<unknown>;
}

export const tools: readonly McpToolContract[] = allTools().map((tool) => {
  const operation = operationOf(tool.name);
  if (operation === undefined) {
    throw new Error(`Tool ${tool.name} has no operation in the contract.`);
  }
  return {
    name: tool.name,
    input: tool.input as Schema.Schema<unknown>,
    output:
      reshaped[tool.name] ??
      (operations[operation].output as Schema.Schema<unknown>),
  };
});

/** Test-only (OQ-46): the input Schema of the tool for a contract operation, such as `createTicket`. */
export const toolInputSchema = (operation: string): Schema.Schema<unknown> => {
  const tool = tools.find((t) => t.name === toolNameOf(operation));
  if (tool === undefined) {
    throw new Error(`No MCP tool for operation ${operation}.`);
  }
  return tool.input;
};
