// Error results for MCP tool calls (plan §4.5, RFC-0006 §4).
// A failed call is a result with `isError`, never a thrown error.

export interface McpErrorResult {
  readonly isError: true;
  readonly content: [{ readonly type: "text"; readonly text: string }];
  readonly structuredContent: Record<string, unknown>;
}

const SKIP = new Set(["_tag", "code", "message", "stack", "name", "cause"]);

const isTagged = (error: unknown): error is { code: string; message: string } =>
  typeof error === "object" &&
  error !== null &&
  typeof (error as { code?: unknown }).code === "string" &&
  typeof (error as { message?: unknown }).message === "string";

const fieldsOf = (error: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(error).filter(([k]) => !SKIP.has(k)));

const DEFECT_MESSAGE = "Unexpected error. See the server log.";

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ").trim();

const pairs = (
  value: unknown,
  format: (item: Record<string, unknown>) => string,
): string => {
  if (!Array.isArray(value)) return "";
  return value
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null,
    )
    .map(format)
    .join(", ");
};

/** The message plus the next step for the codes an agent needs help with (TC-MCP-011). */
const messageForAgent = (
  code: string,
  message: string,
  fields: Record<string, unknown>,
): string => {
  switch (code) {
    case "already_claimed": {
      const stale = fields.stale === true;
      return oneLine(
        `${message} held by ${String(fields.holder)} since ${String(fields.claimed_at)} (${stale ? "stale" : "not stale"}); use release_ticket with force to take over a stale claim.`,
      );
    }
    case "board_required":
    case "board_not_found": {
      const list = pairs(
        fields.boards,
        (b) => `${String(b.id)} (${String(b.name)})`,
      );
      return oneLine(list === "" ? message : `${message} boards: ${list}.`);
    }
    case "tag_in_use": {
      const list = pairs(
        fields.tickets,
        (t) => `${String(t.ticket ?? t.id)} by ${String(t.holder)}`,
      );
      return oneLine(list === "" ? message : `${message} claimed: ${list}.`);
    }
    case "reltype_not_found": {
      const types = Array.isArray(fields.types)
        ? fields.types.map((t) => String(t)).join(", ")
        : "";
      if (types === "" || typeof fields.type !== "string") {
        return oneLine(message);
      }
      return oneLine(
        `${message} unknown type ${fields.type}; types on this board: ${types}.`,
      );
    }
    case "schema_outdated":
    case "schema_too_new":
      return oneLine(message);
    default:
      return oneLine(message);
  }
};

/** Turns a tagged error, adapter input error or defect into a tool result. */
export const errorResult = (
  error: unknown,
  stderr: (text: string) => void,
): McpErrorResult => {
  if (isTagged(error)) {
    const fields = fieldsOf(error);
    const { code, message } = error;
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `${code}: ${messageForAgent(code, message, fields)}`,
        },
      ],
      structuredContent: { code, message, ...fields },
    };
  }
  const detail =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  stderr(`kb mcp: ${detail.replace(/\s*\n\s*/g, " ")}\n`);
  return {
    isError: true,
    content: [{ type: "text", text: DEFECT_MESSAGE }],
    structuredContent: { message: DEFECT_MESSAGE },
  };
};
