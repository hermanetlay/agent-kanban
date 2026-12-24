// The operation table (RFC-0004 §4, §9): every KanbanClient operation with its input and output
// Schema and the surfaces that expose it. The adapters parse into these Schemas, so the CLI and the
// MCP tools cannot drift apart. No operation carries a file path (FR32).
//
// Inputs describe what a caller can send. `board` and `holder` are optional here because the
// adapters fill them from KB_BOARD, KB_AGENT and `--as` before calling the client; a call that
// still has no holder fails with `invalid_input` (RFC-0004 §5).
import { Schema } from "effect";

const text = Schema.String;
const opt = Schema.optional;
const texts = Schema.Array(Schema.String);

/** `M`: an MCP tool. `C`: a CLI command (RFC-0004 §9). */
export type Surface = "M" | "C";
const M_C: readonly Surface[] = ["M", "C"];
const C: readonly Surface[] = ["C"];

const claimRecord = Schema.Struct({
  ticket_id: text,
  holder: text,
  claimed_at: text,
});
const column = Schema.Struct({
  board_id: text,
  id: text,
  name: text,
  position: Schema.Number,
  auto_release: Schema.Number,
});
const relType = Schema.Struct({
  board_id: text,
  id: text,
  name: text,
  inverse: text,
});
const ticketLink = Schema.Struct({ type: text, to: text });
const ticketView = Schema.Struct({
  id: text,
  board: text,
  number: Schema.Number,
  title: text,
  column: text,
  rank: text,
  archived: Schema.Boolean,
  rev: Schema.Number,
  created: text,
  updated: text,
  body: text,
  tags: texts,
  links: Schema.Array(ticketLink),
  claim: Schema.NullOr(
    Schema.Struct({ holder: text, claimed_at: text, stale: Schema.Boolean }),
  ),
});
const ticketSummary = Schema.Struct({
  id: text,
  title: text,
  column: text,
  rank: text,
  tags: texts,
  rev: Schema.Number,
  holder: Schema.NullOr(text),
  stale: Schema.Boolean,
});
const linkRef = Schema.Struct({ from: text, type: text, to: text });
const markdownResult = Schema.Struct({ ticket: ticketView, warnings: texts });

const idInput = Schema.Struct({ id: text });
const boardInput = Schema.Struct({ board: opt(text) });
const linkInput = Schema.Struct({ from: text, type: text, to: text });

/** Which tickets a list shows. */
const listFilters = {
  column: opt(text),
  tags: opt(texts),
  claimed: opt(Schema.Boolean),
  stale: opt(Schema.Boolean),
  archived: opt(Schema.Boolean),
  has_link: opt(texts),
  no_link: opt(texts),
};

export const operations = {
  createBoard: {
    input: Schema.Struct({ name: text }),
    output: Schema.Struct({ board_id: text, created: text }),
    surfaces: M_C,
  },
  listBoards: {
    input: Schema.Struct({}),
    output: Schema.Array(Schema.Struct({ id: text, name: text })),
    surfaces: C,
  },
  renameBoard: {
    input: Schema.Struct({ board: opt(text), name: text }),
    output: Schema.Struct({ board_id: text, name: text }),
    surfaces: C,
  },
  deleteBoard: {
    input: boardInput,
    output: Schema.Struct({ board_id: text }),
    surfaces: C,
  },
  setStaleThreshold: {
    input: Schema.Struct({ board: text, minutes: Schema.Number }),
    output: Schema.Struct({
      board: text,
      stale_threshold_minutes: Schema.Number,
    }),
    surfaces: C,
  },
  releaseBoardClaims: {
    input: Schema.Struct({ board: opt(text), holder: opt(text) }),
    output: Schema.Array(claimRecord),
    surfaces: M_C,
  },
  listColumns: {
    input: boardInput,
    output: Schema.Array(column),
    surfaces: C,
  },
  addColumn: {
    input: Schema.Struct({
      name: text,
      position: opt(Schema.Number),
      auto_release: opt(Schema.Boolean),
      board: opt(text),
    }),
    output: column,
    surfaces: M_C,
  },
  renameColumn: {
    input: Schema.Struct({ column: text, name: text, board: opt(text) }),
    output: Schema.Struct({ id: text, name: text }),
    surfaces: M_C,
  },
  removeColumn: {
    input: Schema.Struct({
      board: opt(text),
      column: text,
      move_to: opt(text),
    }),
    output: Schema.Struct({ column: text, moved: Schema.Number }),
    surfaces: C,
  },
  reorderColumn: {
    input: Schema.Struct({
      column: text,
      before: opt(text),
      after: opt(text),
      position: opt(Schema.Number),
      board: opt(text),
    }),
    output: Schema.Array(column),
    surfaces: M_C,
  },
  setColumnFlags: {
    input: Schema.Struct({
      column: text,
      auto_release: opt(Schema.Boolean),
      board: opt(text),
    }),
    output: Schema.Struct({ id: text, auto_release: Schema.Number }),
    surfaces: M_C,
  },
  listRelTypes: {
    input: boardInput,
    output: Schema.Array(relType),
    surfaces: C,
  },
  addRelType: {
    input: Schema.Struct({
      board: opt(text),
      id: text,
      name: opt(text),
      inverse: opt(text),
    }),
    output: relType,
    surfaces: C,
  },
  removeRelType: {
    input: Schema.Struct({ board: opt(text), id: text }),
    output: Schema.Struct({ id: text }),
    surfaces: C,
  },
  listTickets: {
    input: Schema.Struct({
      ...listFilters,
      limit: opt(Schema.Number),
      cursor: opt(text),
      board: opt(text),
    }),
    output: Schema.Struct({
      board: text,
      tickets: Schema.Array(ticketSummary),
      next_cursor: opt(text),
    }),
    surfaces: M_C,
  },
  // Not an MCP tool: a whole board could fill an agent's context.
  listAllTickets: {
    input: Schema.Struct({
      ...listFilters,
      cursor: opt(text),
      board: opt(text),
    }),
    output: Schema.Struct({
      board: text,
      tickets: Schema.Array(ticketSummary),
    }),
    surfaces: C,
  },
  getTicket: { input: idInput, output: ticketView, surfaces: M_C },
  createTicket: {
    input: Schema.Struct({
      title: text,
      body: opt(text),
      column: opt(text),
      tags: opt(texts),
      links: opt(Schema.Array(ticketLink)),
      before: opt(text),
      after: opt(text),
      board: opt(text),
    }),
    output: ticketView,
    surfaces: M_C,
  },
  updateTicket: {
    input: Schema.Struct({
      id: text,
      title: opt(text),
      body: opt(text),
      tags_add: opt(texts),
      tags_remove: opt(texts),
    }),
    output: ticketView,
    surfaces: M_C,
  },
  moveTicket: {
    input: Schema.Struct({
      id: text,
      column: opt(text),
      before: opt(text),
      after: opt(text),
    }),
    output: ticketView,
    surfaces: M_C,
  },
  archiveTicket: { input: idInput, output: ticketView, surfaces: C },
  purgeTicket: { input: idInput, output: text, surfaces: C },
  claimTicket: {
    input: Schema.Struct({ id: text, holder: opt(text) }),
    output: claimRecord,
    surfaces: M_C,
  },
  releaseTicket: {
    input: Schema.Struct({
      id: text,
      holder: opt(text),
      force: opt(Schema.Boolean),
    }),
    output: claimRecord,
    surfaces: M_C,
  },
  getClaimHistory: {
    input: idInput,
    output: Schema.Array(
      Schema.Struct({
        id: Schema.Number,
        ticket_id: text,
        action: text,
        holder: text,
        performed_by: text,
        at: text,
      }),
    ),
    surfaces: M_C,
  },
  linkTickets: { input: linkInput, output: linkRef, surfaces: M_C },
  unlinkTickets: { input: linkInput, output: Schema.Void, surfaces: M_C },
  listTags: {
    input: boardInput,
    output: Schema.Array(Schema.Struct({ name: text, tickets: Schema.Number })),
    surfaces: C,
  },
  deleteTag: {
    input: Schema.Struct({
      tag: text,
      replace_with: opt(text),
      board: opt(text),
    }),
    output: Schema.Array(Schema.Struct({ id: text })),
    surfaces: M_C,
  },
  exportTicket: { input: idInput, output: text, surfaces: C },
  ticketTemplate: { input: boardInput, output: text, surfaces: C },
  createFromMarkdown: {
    input: Schema.Struct({
      text,
      board: opt(text),
      before: opt(text),
      after: opt(text),
    }),
    output: markdownResult,
    surfaces: C,
  },
  updateFromMarkdown: {
    input: Schema.Struct({ id: text, text, force: opt(Schema.Boolean) }),
    output: markdownResult,
    surfaces: C,
  },
  schemaStatus: {
    input: Schema.Struct({ sqlite: opt(Schema.Boolean) }),
    output: Schema.Struct({
      stored: Schema.Number,
      expected: Schema.Number,
      state: Schema.Literals(["ok", "outdated", "too_new"]),
      sqlite: opt(Schema.Struct({ version: text, pinned: Schema.Boolean })),
    }),
    surfaces: C,
  },
} as const;

export type OperationName = keyof typeof operations;

/** The MCP tool name of an operation: snake_case (`createTicket` is `create_ticket`). */
export const toolNameOf = (operation: string): string =>
  operation.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
