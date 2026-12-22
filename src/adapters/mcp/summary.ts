// One-line text summaries for tool results (plan §4.8). Pure functions: no "\n".
// Lanes append new summary functions here; never edit an existing one.

export const createBoardSummary = (result: { board_id: string }): string =>
  `Created board ${result.board_id}.`;

export const releaseBoardClaimsSummary = (result: {
  released: unknown[];
}): string => `Released ${result.released.length} claims.`;

export const deleteTagSummary = (result: {
  tag: string;
  tickets: unknown[];
}): string =>
  `Deleted tag ${result.tag} from ${result.tickets.length} ticket${result.tickets.length === 1 ? "" : "s"}.`;
export const columnToolSummary = (result: {
  readonly id: string;
  readonly board_id?: string;
}): string =>
  result.board_id !== undefined
    ? `Column ${result.id} on ${result.board_id}.`
    : `Column ${result.id}.`;
export const linkTicketsSummary = (result: {
  from: string;
  type: string;
  to: string;
}): string => `Linked ${result.from} ${result.type} ${result.to}.`;

export const unlinkTicketsSummary = (): string => "Unlinked tickets.";
export const listTicketsSummary = (result: {
  readonly board: string;
  readonly tickets: readonly unknown[];
  readonly next_cursor?: string | undefined;
  readonly remaining?: number | undefined;
}): string => {
  const head = `${result.tickets.length} tickets on ${result.board}.`;
  if (result.next_cursor === undefined) return head;
  const more =
    result.remaining !== undefined
      ? `${result.remaining} more match`
      : "More match";
  return `${head} ${more}: pass next_cursor as cursor, or narrow with column, tags or the link filters.`;
};

export const ticketViewSummary = (result: {
  readonly id: string;
  readonly board: string;
  readonly rev: number;
}): string => `${result.id} on ${result.board} (rev ${result.rev}).`;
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
