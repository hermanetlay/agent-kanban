import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Claims, Links, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  rawSql,
  seedF2,
  snapshot,
  withCore,
} from "../support/index.ts";

type Row = Record<string, unknown>;
const TABLES = [
  "tickets",
  "ticket_bodies",
  "tags",
  "links",
  "claims",
  "claim_log",
] as const;

describe("purge", () => {
  test("TC-PRG-001 purge removes the ticket and everything of its own", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        const claims = yield* Claims;
        yield* tickets.update({
          id: "LPF1-2",
          body: "b",
          tags_add: ["x", "y"],
        });
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-1" });
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-2" });
        // five log rows for LPF1-2: claim, release, claim, release, and the live claim
        yield* claimAs("LPF1-2", "agent-a");
        yield* claims.release({ id: "LPF1-2", holder: "agent-a" });
        yield* claimAs("LPF1-2", "agent-a");
        yield* claims.release({ id: "LPF1-2", holder: "agent-a" });
        yield* claimAs("LPF1-2", "agent-b"); // live claim, purged with the ticket
        yield* claimAs("LPF1-3", "agent-a");
        yield* claims.release({ id: "LPF1-3", holder: "agent-a" });

        const before = yield* snapshot([...TABLES]);
        yield* tickets.purge({ id: "LPF1-2" });
        const after = yield* snapshot([...TABLES]);

        const own = (r: Row) =>
          r.id === "LPF1-2" ||
          r.ticket_id === "LPF1-2" ||
          r.from_id === "LPF1-2" ||
          r.to_id === "LPF1-2";
        for (const t of TABLES) {
          expect((after[t] as Row[]).filter(own)).toEqual([]);
          expect(after[t]).toEqual((before[t] as Row[]).filter((r) => !own(r)));
        }
        const log = yield* rawSql(
          "SELECT 1 FROM claim_log WHERE ticket_id = 'LPF1-2'",
        );
        expect((log as unknown[]).length).toBe(0);
      }),
    ));
});
