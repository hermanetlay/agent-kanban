// Readable text for terminals (plan §4.8). Pure functions; lanes add theirs here.
export const okLine = (what: string): string => `OK ${what}`;

interface TicketClaimText {
  readonly holder: string;
  readonly stale: boolean;
}

interface TicketLinkText {
  readonly type: string;
  readonly to: string;
}

interface TicketOne {
  readonly id: string;
  readonly title: string;
  readonly column: string;
  readonly rev: number;
  readonly tags: readonly string[];
  readonly claim: TicketClaimText | null;
  readonly links: readonly TicketLinkText[];
  readonly body: string;
}

interface TicketListRow {
  readonly id: string;
  readonly column: string;
  readonly title: string;
  readonly tags: readonly string[];
  readonly holder: string | null;
  readonly stale?: boolean;
}

interface ClaimRecordText {
  readonly ticket_id: string;
  readonly holder: string;
}

interface HistoryEntryText {
  readonly at: string;
  readonly action: string;
  readonly holder: string;
  readonly performed_by: string;
}

/** One ticket (`ticket get`): header, metadata lines, blank line, body. */
export const ticketOneText = (t: TicketOne): string => {
  const lines = [`${t.id}  ${t.title}`, `column: ${t.column}`, `rev: ${t.rev}`];
  if (t.tags.length > 0) lines.push(`tags: ${t.tags.join(", ")}`);
  if (t.claim !== null)
    lines.push(`claim: ${t.claim.holder}${t.claim.stale ? " (stale)" : ""}`);
  if (t.links.length > 0)
    lines.push(`links: ${t.links.map((l) => `${l.type} ${l.to}`).join(", ")}`);
  lines.push("", t.body);
  return lines.join("\n");
};

/** Ticket list: one line per ticket, then an optional "more" line with remaining count. */
export const ticketListText = (
  tickets: readonly TicketListRow[],
  more?: { readonly remaining: number; readonly cursor: string },
): string => {
  const lines = tickets.map((t) => {
    const parts = [t.id, t.column, t.title];
    if (t.tags.length > 0) parts.push(`[${t.tags.join(", ")}]`);
    if (t.holder !== null)
      parts.push(`${t.holder}${t.stale === true ? " (stale)" : ""}`);
    return parts.join("  ");
  });
  if (more !== undefined)
    lines.push(
      `More tickets match (${more.remaining} remaining). Next: --cursor ${more.cursor}`,
    );
  return lines.join("\n");
};

/** What `board delete` shows before it asks. `archived` tickets are deleted too. */
export const boardDeleteText = (
  board: { readonly id: string; readonly name: string },
  active: readonly TicketListRow[],
  archived: readonly TicketListRow[],
): string => {
  const total = active.length + archived.length;
  const claims = [...active, ...archived]
    .filter((t) => t.holder !== null)
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }))
    .map((t) => `${t.id} by ${t.holder}`);
  return [
    `${board.id}  ${board.name}`,
    `${total} ticket${total === 1 ? "" : "s"} will be deleted${archived.length > 0 ? ` (${archived.length} of them archived)` : ""}.`,
    ...(claims.length > 0 ? [`Claimed: ${claims.join(", ")}`] : []),
  ].join("\n");
};

/** Claim result (`ticket claim`). */
export const claimOkText = (r: ClaimRecordText): string =>
  `Claimed ${r.ticket_id} as ${r.holder}.`;

/** Release result (`ticket release`, `board release-claims`). */
export const releaseOkText = (r: ClaimRecordText): string =>
  `Released ${r.ticket_id} (was ${r.holder}).`;

/** One line per released claim. */
export const releaseListText = (records: readonly ClaimRecordText[]): string =>
  records.map(releaseOkText).join("\n");

/** Claim history (`ticket history`): one line per entry. */
export const claimHistoryText = (
  entries: readonly HistoryEntryText[],
): string =>
  entries
    .map((e) => `${e.at}  ${e.action}  ${e.holder}  by ${e.performed_by}`)
    .join("\n");
