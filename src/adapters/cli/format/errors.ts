// Error output and exit codes (plan §4.5, §4.6). Every command prints errors only through here.
import { errorTable } from "../../../client/errors.ts";

/** A CLI-side input failure (bad flag value, no holder). Printed as `invalid_input`, exit 2. */
export class InvalidInputError extends Error {
  readonly code = "invalid_input" as const;
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}

export interface Out {
  stdout(text: string): void;
  stderr(text: string): void;
  tty: boolean;
}

const SKIP = new Set(["_tag", "code", "message", "stack", "name", "cause"]);

const fieldsOf = (error: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(error).filter(([k]) => !SKIP.has(k)));

const fieldLines = (code: string, f: Record<string, unknown>): string[] => {
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  switch (code) {
    case "board_required":
    case "board_not_found":
      return list(f.boards).map(
        (b: { id: string; name: string }) => `  ${b.id}  ${b.name}`,
      );
    case "already_claimed":
      return [`held by ${String(f.holder)} since ${String(f.claimed_at)}`];
    case "ticket_changed":
      return [
        `expected rev ${String(f.expected_rev)}, current rev ${String(f.current_rev)}`,
      ];
    case "tag_in_use":
      return list(f.tickets).map(
        (t: { id: string; holder: string }) => `  ${t.id}  ${t.holder}`,
      );
    default:
      return [];
  }
};

/** Prints a tagged error to stderr and returns its exit code. `extra` adds fields (for example `command`). */
export const formatError = (
  error: { code: string; message: string },
  out: Out,
  json: boolean,
  extra: Record<string, unknown> = {},
): number => {
  const fields = { ...fieldsOf(error), ...extra };
  if (json || !out.tty) {
    out.stderr(
      `${JSON.stringify({ code: error.code, message: error.message, ...fields })}\n`,
    );
  } else {
    const lines = [error.message, ...fieldLines(error.code, fields)];
    out.stderr(`${lines.join("\n")}\n`);
  }
  return errorTable[error.code]?.exit ?? 1;
};

/** A defect (anything that is not a tagged error): exit 1, no stack on stdout. */
export const formatDefect = (
  error: unknown,
  out: Out,
  json: boolean,
): number => {
  const message = error instanceof Error ? error.message : String(error);
  if (json || !out.tty)
    out.stderr(`${JSON.stringify({ message })}\n`); // no code: RFC-0004 §5
  else out.stderr(`unexpected error: ${message}\n`);
  return 1;
};
