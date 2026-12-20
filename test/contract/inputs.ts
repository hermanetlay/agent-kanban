// A valid input for every client operation (RFC-0004 §4), used by the contract tests
// (TC-CON-001, 003, VER-002, 003). Boards and tickets are those of fixture F2 (LPF1-1 to
// LPF1-4), with board F3 for operations that need a second board. Operations that need a
// state the fixture lacks (a claimed ticket, a cycle) say so beside the input.
export const valid: Record<string, Record<string, unknown>> = {
  createBoard: { name: "New Board" },
  listBoards: {},
  renameBoard: { board: "OT1", name: "Ops" },
  deleteBoard: { board: "OT1" },
  releaseBoardClaims: { board: "LPF1", holder: "agent-a" },
  addColumn: { board: "LPF1", name: "qa" },
  renameColumn: { board: "LPF1", column: "review", name: "Review" },
  reorderColumn: { board: "LPF1", column: "review", position: 0 },
  setColumnFlags: { board: "LPF1", column: "review", auto_release: true },
  removeColumn: { board: "LPF1", column: "review", move_to: "todo" },
  listRelTypes: { board: "LPF1" },
  addRelType: {
    board: "LPF1",
    id: "causes",
    inverse: "caused-by",
    blocking: false,
  },
  removeRelType: { board: "LPF1", id: "relates-to" },
  listTickets: { board: "LPF1" },
  getTicket: { id: "LPF1-1" },
  createTicket: { board: "LPF1", title: "New ticket" },
  updateTicket: { id: "LPF1-1", title: "Renamed" },
  moveTicket: { id: "LPF1-1", column: "todo" },
  archiveTicket: { id: "LPF1-2" },
  purgeTicket: { id: "LPF1-3" },
  nextTicket: { board: "LPF1" },
  claimTicket: { id: "LPF1-1", holder: "agent-a" },
  releaseTicket: { id: "LPF1-1", holder: "agent-a" }, // needs LPF1-1 claimed by agent-a
  getClaimHistory: { id: "LPF1-1" },
  linkTickets: { from: "LPF1-3", type: "depends-on", to: "LPF1-1" },
  unlinkTickets: { from: "LPF1-3", type: "depends-on", to: "LPF1-1" }, // needs that link
  listTags: { board: "LPF1" },
  mergeTags: { board: "LPF1", tags: ["a"], into: "b" }, // needs tag a on a ticket
  renameTag: { board: "LPF1", old: "a", new: "c" }, // needs tag a on a ticket
  exportTicket: { id: "LPF1-1" },
  ticketTemplate: { board: "LPF1" },
  createFromMarkdown: {
    board: "LPF1",
    text: "---\ntitle: From markdown\n---\nBody.",
  },
  updateFromMarkdown: { id: "LPF1-1", text: "---\ntitle: Edited\n---\nBody." },
  doctor: {},
  schemaStatus: {},
};
