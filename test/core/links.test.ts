import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Links, Tickets } from "../../src/core/index.ts";
import {
  expectError,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  seedMany,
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
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        expect(yield* rows()).toHaveLength(1);
        const a = yield* tickets.get({ id: "LPF1-3" });
        const b = yield* tickets.get({ id: "LPF1-1" });
        expect((a as { links: unknown[] }).links).toContainEqual(
          expect.objectContaining({ type: "depends-on", to: "LPF1-1" }),
        );
        expect((b as { links: unknown[] }).links).toContainEqual(
          expect.objectContaining({ type: "blocks", to: "LPF1-3" }),
        );
      }),
    ));

  test("TC-LNK-002 a link named by its inverse is stored in canonical direction", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        expect(yield* rows()).toEqual([
          expect.objectContaining({
            from_id: "LPF1-3",
            type: "depends-on",
            to_id: "LPF1-1",
          }),
        ]);
      }),
    ));

  test("TC-LNK-003 symmetric links are one link", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "relates-to", to: "LPF1-2" });
        // errors.md §2: the second call succeeds with no change
        yield* links.link({ from: "LPF1-2", type: "relates-to", to: "LPF1-1" });
        expect(yield* rows()).toHaveLength(1);
      }),
    ));

  test("TC-LNK-004 the same blocking link twice", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        expect(yield* rows()).toHaveLength(1);
      }),
    ));

  test("TC-LNK-005 a direct cycle is rejected", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        const err = yield* expectError(
          links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-3" }),
          "cycle_detected",
          22,
        );
        expect(JSON.stringify(err)).toContain("LPF1-1");
        expect(JSON.stringify(err)).toContain("LPF1-3");
        expect(yield* rows()).toHaveLength(1);
      }),
    ));

  test("TC-LNK-006 a longer cycle, and one written with inverse names", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-2" });
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-3" });
        const before = yield* rows();
        for (const call of [
          links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" }),
          links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" }),
        ]) {
          const err = yield* expectError(call, "cycle_detected", 22);
          const text = JSON.stringify(err);
          for (const id of ["LPF1-1", "LPF1-2", "LPF1-3"])
            expect(text).toContain(id);
        }
        expect(yield* rows()).toEqual(before);
      }),
    ));

  test("TC-LNK-007 non-blocking types never form a cycle error", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "relates-to", to: "LPF1-2" });
        yield* links.link({ from: "LPF1-2", type: "relates-to", to: "LPF1-3" });
        yield* links.link({ from: "LPF1-3", type: "relates-to", to: "LPF1-1" });
        expect(yield* rows()).toHaveLength(3);
      }),
    ));

  test("TC-LNK-008 a self link", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        yield* expectError(
          links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-1" }),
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
        const t5 = (yield* tickets.create({
          board: "LPF1",
          title: "five",
        })) as { id: string };
        // 1 <- 2, 1 <- 3, 2 <- 5, 3 <- 5
        yield* links.link({ from: "LPF1-2", type: "depends-on", to: "LPF1-1" });
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        yield* links.link({ from: t5.id, type: "depends-on", to: "LPF1-2" });
        yield* links.link({ from: t5.id, type: "depends-on", to: "LPF1-3" });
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
          links.link({ from: "LPF1-1", type: "depends-on", to: "OT1-1" }),
          "invalid_input",
          2,
        );
        yield* expectError(
          tickets.create({
            board: "LPF1",
            title: "x",
            links: [{ type: "depends-on", to: "OT1-1" }],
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
          links.link({ from: "LPF1-99", type: "depends-on", to: "LPF1-1" }),
          "ticket_not_found",
          11,
        );
        yield* expectError(
          links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-99" }),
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
        yield* expectError(
          links.link({ from: "LPF1-1", type: "nope", to: "LPF1-2" }),
          "reltype_not_found",
          13,
        );
        expect(yield* rows()).toHaveLength(0);
      }),
    ));

  test("TC-LNK-013 unlink, by canonical or inverse name", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        const rev = ((yield* tickets.get({ id: "LPF1-3" })) as { rev: number })
          .rev;
        yield* links.unlink({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        expect(yield* rows()).toHaveLength(0);
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
        yield* links.unlink({
          from: "LPF1-3",
          type: "depends-on",
          to: "LPF1-1",
        });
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

  test("TC-LNK-015 a deep chain", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        yield* seedMany("LPF1", 500);
        const links = yield* Links;
        const ids = (yield* rawSql(
          "SELECT id FROM tickets WHERE board_id = 'LPF1' ORDER BY number",
        )).map((r: { id: string }) => r.id);
        for (let i = 1; i < ids.length; i++)
          yield* rawSql(
            "INSERT INTO links (from_id, type, to_id) VALUES (?, 'depends-on', ?)",
            [ids[i], ids[i - 1]],
          );
        const first = ids[0] as string;
        const last = ids[ids.length - 1] as string;
        const t0 = performance.now();
        const err = yield* expectError(
          links.link({ from: first, type: "depends-on", to: last }),
          "cycle_detected",
          22,
        );
        expect(performance.now() - t0).toBeLessThan(1000);
        const path = (err as { path: string[] }).path;
        expect(new Set(path).size).toBe(500);
      }),
    ));

  test("TC-LNK-017 a move or title change keeps links", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-1" });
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

  test("TC-LNK-018 links to an archived ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const links = yield* Links;
        const tickets = yield* Tickets;
        yield* tickets.archive({ id: "LPF1-2" });
        // Addendum/RFC-0003 §3: linking to an archived ticket is allowed.
        yield* links.link({ from: "LPF1-3", type: "depends-on", to: "LPF1-2" });
        expect(
          ((yield* tickets.get({ id: "LPF1-3" })) as { links: unknown[] })
            .links,
        ).toHaveLength(1);
        // Archiving the target of an existing link keeps the link.
        yield* links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-3" });
        yield* tickets.archive({ id: "LPF1-3" });
        expect(yield* rows()).toHaveLength(2);
      }),
    ));
});
