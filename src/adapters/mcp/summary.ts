// One-line text summaries for tool results (plan §4.8). Pure functions: no "\n".
// Lanes append new summary functions here; never edit an existing one.

export const createBoardSummary = (result: { board_id: string }): string =>
  `Created board ${result.board_id}.`;

export const releaseBoardClaimsSummary = (result: {
  released: unknown[];
}): string => `Released ${result.released.length} claims.`;

export const linkTicketsSummary = (result: {
  from: string;
  type: string;
  to: string;
}): string => `Linked ${result.from} ${result.type} ${result.to}.`;

export const unlinkTicketsSummary = (): string => "Unlinked tickets.";
