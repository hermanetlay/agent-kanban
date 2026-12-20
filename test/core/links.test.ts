import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Links, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  withCore,
} from "../support/index.ts";

const rows = () => rawSql("SELECT * FROM links ORDER BY from_id, type, to_id");

describe("links", () => {
  test("TC-LNK-001 a link is stored once and shows both ways", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        expect(yield* rows()).toEqual([
          { from_id: "LPF1-1", type: "blocks", to_id: "LPF1-3" },
        ]);
        const a = yield* tickets.get({ id: "LPF1-1" });
        const b = yield* tickets.get({ id: "LPF1-3" });
        expect((a as { links: unknown[] }).links).toContainEqual({
          type: "blocks",
          to: "LPF1-3",
        });
        expect((b as { links: unknown[] }).links).toContainEqual({
          type: "is-blocked-by",
          to: "LPF1-1",
        });
      }),
    ));

  test("TC-LNK-002 a link named by its inverse is stored in canonical direction", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({
          from: "LPF1-3",
          type: "is-blocked-by",
          to: "LPF1-1",
        });
        expect(yield* rows()).toEqual([
          { from_id: "LPF1-1", type: "blocks", to_id: "LPF1-3" },
        ]);
      }),
    ));

  test("TC-LNK-003 symmetric links are one link", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const links = yield* Links;
        yield* boards.addRelType({
          board: "LPF1",
          id: "pairs-with",
          inverse: "pairs-with",
        });
        yield* links.link({ from: "LPF1-1", type: "pairs-with", to: "LPF1-2" });
        // OQ-21: the second call succeeds with no change
        yield* links.link({ from: "LPF1-2", type: "pairs-with", to: "LPF1-1" });
        expect(yield* rows()).toHaveLength(1);
      }),
    ));

  test("TC-LNK-004 the same link twice", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        expect(yield* rows()).toHaveLength(1);
      }),
    ));

  test("TC-LNK-005 a direct loop is allowed", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        yield* links.link({ from: "LPF1-3", type: "blocks", to: "LPF1-1" });
        expect(yield* rows()).toHaveLength(2);
      }),
    ));

  test("TC-LNK-006 a longer loop, and one written with inverse names, are allowed", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* links.link({ from: "LPF1-2", type: "blocks", to: "LPF1-3" });
        yield* links.link({ from: "LPF1-3", type: "blocks", to: "LPF1-1" });
        expect(yield* rows()).toHaveLength(3);
        // The same link by its inverse name is a duplicate: no change.
        yield* links.link({
          from: "LPF1-1",
          type: "is-blocked-by",
          to: "LPF1-3",
        });
        expect(yield* rows()).toHaveLength(3);
      }),
    ));

  test("TC-LNK-008 a self link", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* expectError(
          links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-1" }),
          "invalid_input",
          2,
        );
        expect(yield* rows()).toHaveLength(0);
      }),
    ));

  test("TC-LNK-009 a diamond is allowed", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* tickets.create({ board: "LPF1", title: "five" });
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        yield* links.link({ from: "LPF1-2", type: "blocks", to: "LPF1-4" });
        yield* links.link({ from: "LPF1-3", type: "blocks", to: "LPF1-4" });
        expect(yield* rows()).toHaveLength(4);
      }),
    ));

  test("TC-LNK-010 links to another board are rejected", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const links = yield* Links;
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        yield* expectError(
          links.link({ from: "LPF1-1", type: "blocks", to: "OT1-1" }),
          "invalid_input",
          2,
        );
        yield* expectError(
          tickets.create({
            board: "LPF1",
            title: "x",
            links: [{ type: "is-blocked-by", to: "OT1-1" }],
          }),
          "invalid_input",
          2,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-LNK-011 link with an unknown ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* expectError(
          links.link({ from: "LPF1-99", type: "blocks", to: "LPF1-1" }),
          "ticket_not_found",
          11,
        );
        yield* expectError(
          links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-99" }),
          "ticket_not_found",
          11,
        );
        expect(yield* rows()).toHaveLength(0);
      }),
    ));

  test("TC-LNK-012 unknown relationship type", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const before = yield* snapshot();
        yield* expectError(
          links.link({ from: "LPF1-1", type: "nope", to: "LPF1-2" }),
          "reltype_not_found",
          13,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-LNK-013 unlink, by canonical or inverse name", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        const rev = ((yield* tickets.get({ id: "LPF1-3" })) as { rev: number })
          .rev;
        yield* links.unlink({
          from: "LPF1-3",
          type: "is-blocked-by",
          to: "LPF1-1",
        });
        expect(yield* rows()).toHaveLength(0);
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        yield* links.unlink({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        expect(yield* rows()).toHaveLength(0);
        expect(
          ((yield* tickets.get({ id: "LPF1-3" })) as { rev: number }).rev,
        ).toBe(rev);
      }),
    ));

  test("TC-LNK-014 unlink a link that does not exist", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const before = yield* snapshot();
        yield* expectError(
          links.unlink({ from: "LPF1-1", type: "blocks", to: "LPF1-3" }),
          "link_not_found",
          15,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-LNK-017 a move or title change keeps links", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        const before = yield* rows();
        yield* tickets.move({ id: "LPF1-1", column: "done" });
        yield* tickets.update({ id: "LPF1-1", title: "renamed" });
        expect(yield* rows()).toEqual(before);
        expect(
          ((yield* tickets.get({ id: "LPF1-3" })) as { links: unknown[] })
            .links,
        ).toHaveLength(1);
        expect(
          ((yield* tickets.get({ id: "LPF1-1" })) as { links: unknown[] })
            .links,
        ).toHaveLength(1);
      }),
    ));

  test("TC-LNK-018 linking to or from an archived ticket is invalid_input and stores nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* tickets.archive({ id: "LPF1-2" });
        const before = yield* snapshot();
        yield* expectError(
          links.link({ from: "LPF1-3", type: "blocks", to: "LPF1-2" }),
          "invalid_input",
          { exit: 2 },
        );
        yield* expectError(
          links.link({ from: "LPF1-2", type: "blocks", to: "LPF1-3" }),
          "invalid_input",
          { exit: 2 },
        );
        yield* expectError(
          tickets.create({
            board: "LPF1",
            title: "x",
            links: [{ type: "blocks", to: "LPF1-2" }],
          }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
        expect(yield* rows()).toHaveLength(0);
      }),
    ));

  test("TC-LNK-019 archiving removes the ticket's links, both ways", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const boards = yield* Boards;
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* boards.addRelType({
          board: "LPF1",
          id: "pairs-with",
          inverse: "pairs-with",
        });
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* links.link({ from: "LPF1-2", type: "blocks", to: "LPF1-3" });
        yield* links.link({
          from: "LPF1-2",
          type: "pairs-with",
          to: "LPF1-4",
        });
        // A link between the other tickets must stay untouched.
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-4" });
        yield* tickets.update({ id: "LPF1-2", tags_add: ["x"] });
        yield* claimAs("LPF1-2", "agent-a");
        const revs = new Map<string, number>();
        for (const id of ["LPF1-1", "LPF1-2", "LPF1-3", "LPF1-4"])
          revs.set(id, ((yield* tickets.get({ id })) as { rev: number }).rev);

        yield* tickets.archive({ id: "LPF1-2" });

        const left = (yield* rows()) as {
          from_id: string;
          type: string;
          to_id: string;
        }[];
        expect(
          left.some((r) => r.from_id === "LPF1-2" || r.to_id === "LPF1-2"),
        ).toBe(false);
        expect(left).toEqual([
          { from_id: "LPF1-1", type: "blocks", to_id: "LPF1-4" },
        ]);
        for (const id of ["LPF1-1", "LPF1-3", "LPF1-4"]) {
          const t = (yield* tickets.get({ id })) as {
            rev: number;
            links: { type: string; to: string }[];
          };
          expect(t.rev).toBe(revs.get(id));
          expect(t.links.some((l) => l.to === "LPF1-2")).toBe(false);
        }
        const archived = (yield* tickets.get({ id: "LPF1-2" })) as {
          rev: number;
          tags: readonly string[];
          claim: { holder: string } | null;
          links: { type: string; to: string }[];
        };
        expect(archived.rev).toBe(revs.get("LPF1-2"));
        expect([...archived.tags]).toEqual(["x"]);
        expect(archived.claim?.holder).toBe("agent-a");
        expect(archived.links).toEqual([]);

        const afterFirst = yield* snapshot();
        yield* tickets.archive({ id: "LPF1-2" });
        expect(yield* snapshot()).toEqual(afterFirst);
      }),
    ));
});
