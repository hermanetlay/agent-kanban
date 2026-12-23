// Defaults from the environment for the MCP tools (plan §4.4).
// The adapter never imports core error classes; ToolInputError carries the same shape.

/** A bad tool argument that the adapter detects before calling the client. */
export class ToolInputError extends Error {
  readonly code = "invalid_input" as const;
  constructor(message: string) {
    super(message);
    this.name = "ToolInputError";
  }
}

/** `args.board`, else `KB_BOARD` from the run env, else undefined. An empty `KB_BOARD` is not set. Always an ID, never a name. */
export const boardOf = (
  args: { readonly board?: string | undefined },
  env: Record<string, string | undefined>,
): string | undefined => args.board ?? (env.KB_BOARD || undefined);

/**
 * `args.holder` when it is a string (even ""; the core rejects it, no fallback, OQ-10),
 * else `KB_AGENT`. Missing both fails invalid_input naming the missing field (RFC-0006 §3).
 */
export const holderOf = (
  args: { readonly holder?: string | undefined },
  env: Record<string, string | undefined>,
): string => {
  const holder = typeof args.holder === "string" ? args.holder : env.KB_AGENT;
  if (holder === undefined) {
    throw new ToolInputError("holder is required: pass holder or set KB_AGENT");
  }
  return holder;
};
