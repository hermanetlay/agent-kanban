// One-line text summaries for tool results (plan §4.8). Pure functions: no "\n".
// Lanes append new summary functions here; never edit an existing one.

export const createBoardSummary = (result: { board_id: string }): string =>
  `Created board ${result.board_id}.`;

export const releaseBoardClaimsSummary = (result: {
  released: unknown[];
}): string => `Released ${result.released.length} claims.`;

export const claimTicketSummary = (result: {
  ticket_id: string;
  holder: string;
}): string => `Claimed ${result.ticket_id} as ${result.holder}.`;

export const releaseTicketSummary = (result: {
  ticket_id: string;
  holder: string;
}): string => `Released ${result.ticket_id} (was ${result.holder}).`;

export const claimHistorySummary = (result: {
  entries: { ticket_id: string }[];
}): string => {
  const id = result.entries[0]?.ticket_id;
  return `${result.entries.length} entries${id !== undefined ? ` for ${id}` : ""}.`;
};
