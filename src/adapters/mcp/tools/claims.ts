// Claim tools (Phase 3, lane C).

import { Effect } from "effect";
import { operations } from "../../../client/operations.ts";
import { holderOf } from "../env.ts";
import {
  claimHistorySummary,
  claimTicketSummary,
  releaseTicketSummary,
} from "../summary.ts";
import { defineTool, type ToolDef } from "../tool.ts";

export const claimTicket = defineTool({
  name: "claim_ticket",
  description:
    "Claim a ticket for a holder so you can work on it: list tickets you could take, claim one, work, then release it or move it to a column that releases. Fails with already_claimed if another holder has it, carrying the holder and whether the claim is stale; use release_ticket with force to take over a stale claim.",
  input: operations.claimTicket.input,
  run: (args, ctx) => {
    const holder = holderOf(args, ctx.env);
    return ctx.use((client) => client.claimTicket({ id: args.id, holder }));
  },
  summary: claimTicketSummary,
});

export const releaseTicket = defineTool({
  name: "release_ticket",
  description:
    "Release a ticket claim. Without force only the holder can release it, and anyone else gets not_claim_holder. With force you release a claim held by someone else, whether or not it is stale, to take over abandoned work; the result shows the former holder.",
  input: operations.releaseTicket.input,
  run: (args, ctx) => {
    const holder = holderOf(args, ctx.env);
    const force = args.force;
    return ctx.use((client) =>
      client.releaseTicket({
        id: args.id,
        holder,
        ...(force !== undefined ? { force } : {}),
      }),
    );
  },
  summary: releaseTicketSummary,
});

export const getClaimHistory = defineTool({
  name: "get_claim_history",
  description:
    "List the claim history of a ticket, newest first, with each action (claim, re-claim, release, force-release) and who performed it. Use it to see who held a ticket and when.",
  input: operations.getClaimHistory.input,
  run: (args, ctx) =>
    ctx
      .use((client) => client.getClaimHistory({ id: args.id }))
      .pipe(Effect.map((entries) => ({ entries }))),
  summary: claimHistorySummary,
});

// biome-ignore lint/suspicious/noExplicitAny: one array of tools with different input types
export const claimTools: ToolDef<any>[] = [
  claimTicket,
  releaseTicket,
  getClaimHistory,
];
