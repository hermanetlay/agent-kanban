// A valid input for every client operation (RFC-0004 §4), used by the contract tests
// (TC-CON-001, 003, VER-002, 003). Each case runs on its own fresh F3 store (LPF1-1 to
// LPF1-4 plus OT1) so cases do not interfere. `setup` names state the fixture lacks.
export type SetupName =
  "claim-LPF1-1" | "link-LPF1-3-depends-LPF1-1" | "tag-a-on-LPF1-1";

export type ValidInput = {
  // Omit `input` for no-arg operations (convention 1).
  input?: Record<string, unknown>;
  setup?: SetupName;
};

export const valid: Record<string, ValidInput> = {
  createBoard: { input: { name: "New Board" } },
  listBoards: {},
  renameBoard: { input: { board: "OT1", name: "Ops" } },
  deleteBoard: { input: { board: "OT1" } },
  releaseBoardClaims: { input: { board: "LPF1", holder: "agent-a" } },
  addColumn: { input: { board: "LPF1", name: "qa" } },
  renameColumn: {
    input: { board: "LPF1", column: "review", name: "QA Review" },
  },
  reorderColumn: { input: { board: "LPF1", column: "review", position: 0 } },
  setColumnFlags: {
    input: { board: "LPF1", column: "review", auto_release: true },
  },
  removeColumn: { input: { board: "LPF1", column: "review", move_to: "todo" } },
  listRelTypes: { input: { board: "LPF1" } },
  addRelType: {
    input: {
      board: "LPF1",
      id: "causes",
      name: "causes",
      inverse: "caused-by",
      blocking: false,
    },
  },
  removeRelType: { input: { board: "LPF1", id: "relates-to" } },
  listTickets: { input: { board: "LPF1" } },
  getTicket: { input: { id: "LPF1-1" } },
  createTicket: { input: { board: "LPF1", title: "New ticket" } },
  updateTicket: { input: { id: "LPF1-1", title: "Renamed" } },
  moveTicket: { input: { id: "LPF1-1", column: "todo" } },
  archiveTicket: { input: { id: "LPF1-2" } },
  purgeTicket: { input: { id: "LPF1-3" } },
  nextTicket: { input: { board: "LPF1", column: "todo" } },
  claimTicket: { input: { id: "LPF1-1", holder: "agent-a" } },
  releaseTicket: {
    input: { id: "LPF1-1", holder: "agent-a" },
    setup: "claim-LPF1-1",
  },
  getClaimHistory: { input: { id: "LPF1-1" } },
  linkTickets: { input: { from: "LPF1-3", type: "depends-on", to: "LPF1-1" } },
  unlinkTickets: {
    input: { from: "LPF1-3", type: "depends-on", to: "LPF1-1" },
    setup: "link-LPF1-3-depends-LPF1-1",
  },
  listTags: { input: { board: "LPF1" } },
  mergeTags: {
    input: { board: "LPF1", tags: ["a"], into: "b" },
    setup: "tag-a-on-LPF1-1",
  },
  renameTag: {
    input: { board: "LPF1", old: "a", new: "c" },
    setup: "tag-a-on-LPF1-1",
  },
  exportTicket: { input: { id: "LPF1-1" } },
  ticketTemplate: { input: { board: "LPF1" } },
  createFromMarkdown: {
    input: {
      board: "LPF1",
      text: "---\ntitle: From markdown\n---\nBody.",
    },
  },
  updateFromMarkdown: {
    input: { id: "LPF1-1", text: "---\ntitle: Edited\n---\nBody." },
  },
  doctor: { input: {} },
  schemaStatus: {},
  // OQ-16/OQ-36: CLI-exposed board config op; included so the contract table is complete.
  setStaleThreshold: { input: { board: "LPF1", minutes: 10 } },
};
