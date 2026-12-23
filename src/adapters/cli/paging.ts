// Reads a ticket list to its end (RFC-0005 §4).
import { Effect } from "effect";
import type { KanbanClientShape } from "../../client/index.ts";
import type { OpenRun } from "./context.ts";

export type ListInput = NonNullable<
  Parameters<KanbanClientShape["listTickets"]>[0]
>;
export type ListResult = Effect.Success<
  ReturnType<KanbanClientShape["listTickets"]>
>;
export type ListTicket = ListResult["tickets"][number];

/** Every ticket of the list, from the cursor of `input` on. */
export const everyTicket = (
  client: KanbanClientShape,
  input: ListInput,
): OpenRun<ListTicket[]> =>
  Effect.gen(function* () {
    const tickets: ListTicket[] = [];
    let page: ListResult = yield* client.listTickets(input);
    tickets.push(...page.tickets);
    while (page.next_cursor !== undefined) {
      page = yield* client.listTickets({ ...input, cursor: page.next_cursor });
      tickets.push(...page.tickets);
    }
    return tickets;
  });
