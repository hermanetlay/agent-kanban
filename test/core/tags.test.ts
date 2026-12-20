import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Query, Tags, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  rawSql,
  seedF2,
  seedF3,
  snapshot,
  T0,
  withCore,
  withFault,
} from "../support/index.ts";

// Tag services on a real store (RFC-0003 section 5, errors.md section 2).

const tagNames = (board: string) =>
  Effect.gen(function* () {
    const tags = yield* Tags;
    return (yield* tags.list({ board })).map((t) => t.name);
  });

const setTags = (id: string, tags: string[]) =>
  Effect.gen(function* () {
    const t = yield* Tickets;
    return yield* t.update({ id, tags });
  });

const getTicket = (id: string) =>
  Effect.gen(function* () {
    const t = yield* Tickets;
    return yield* t.get(id);
  });

describe("tags: creation and scope", () => {
  test("TC-TAG-001 tags are created on first use, in lowercase", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["Auth"]);
        expect(yield* tagNames("LPF1")).toEqual(["auth"]);
      }),
    ));

  test("TC-TAG-002 the same name on two boards is two tags", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* setTags("LPF1-1", ["auth"]);
        yield* setTags("OT1-1", ["auth"]);
        expect(yield* tagNames("LPF1")).toEqual(["auth"]);
        expect(yield* tagNames("OT1")).toEqual(["auth"]);
        const before = (yield* getTicket("OT1-1")).rev;
        const tags = yield* Tags;
        yield* tags.rename({ board: "LPF1", from: "auth", to: "ui" });
        const ot = yield* getTicket("OT1-1");
        expect(ot.tags).toEqual(["auth"]);
        expect(ot.rev).toBe(before);
      }),
    ));

  test("TC-TAG-003 tag filter works on one board only", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* setTags("LPF1-1", ["auth"]);
        yield* setTags("OT1-1", ["auth"]);
        const q = yield* Query;
        const r = yield* q.list({ board: "LPF1", tags: ["auth"] });
        expect(r.tickets.map((t) => t.id)).toEqual(["LPF1-1"]);
        // Several boards and no board given: the board rule applies to tag filters.
        yield* expectError(q.list({ tags: ["auth"] }), "board_required");
      }),
    ));

  test("TC-TAG-004 tag commands follow the board rule", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const tags = yield* Tags;
        const calls = (board?: string) => [
          tags.list({ board }),
          tags.rename({ board, from: "a", to: "b" }),
          tags.merge({ board, tags: ["a"], into: "b" }),
        ];
        for (const e of calls()) yield* expectError(e, "board_required", 3);
        for (const e of calls("ZZZ9"))
          yield* expectError(e, "board_not_found", 10);
      }),
    ));

  test("TC-TAG-005 a tag disappears when its last ticket loses it", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["x"]);
        yield* setTags("LPF1-1", []);
        expect(yield* tagNames("LPF1")).not.toContain("x");
        const rows = yield* rawSql("SELECT * FROM tags WHERE name = 'x'");
        expect(rows).toEqual([]);
      }),
    ));

  test("TC-TAG-017 empty, spaces-only and very long tag names", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        // OQ: rules are open (not specified in errors.md section 2). Pin the
        // outcome only: stored or rejected, and a rejection leaves no row.
        const names = ["", "   ", " a ", "x".repeat(50), "x".repeat(51)];
        for (const name of names) {
          const before = yield* snapshot(["tags", "ticket_tags"]);
          const r = yield* Effect.result(setTags("LPF1-1", [name]));
          if (r._tag === "Failure") {
            expect(yield* snapshot(["tags", "ticket_tags"])).toEqual(before);
          } else {
            const stored = yield* tagNames("LPF1");
            expect(stored.every((n) => n === n.trim().toLowerCase())).toBe(
              true,
            );
            expect(stored.includes("")).toBe(false);
            yield* setTags("LPF1-1", []);
          }
        }
      }),
    ));
});

describe("tags: rename", () => {
  test("TC-TAG-006 rename", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        for (const id of ["LPF1-1", "LPF1-2", "OT1-1"])
          yield* setTags(id, ["a"]);
        const revs = {
          one: (yield* getTicket("LPF1-1")).rev,
          two: (yield* getTicket("LPF1-2")).rev,
          ot: (yield* getTicket("OT1-1")).rev,
        };
        const tags = yield* Tags;
        yield* tags.rename({ board: "LPF1", from: "a", to: "b" });
        const one = yield* getTicket("LPF1-1");
        const two = yield* getTicket("LPF1-2");
        const ot = yield* getTicket("OT1-1");
        expect(one.tags).toEqual(["b"]);
        expect(two.tags).toEqual(["b"]);
        expect(one.rev).toBe(revs.one + 1);
        expect(two.rev).toBe(revs.two + 1);
        expect(ot.tags).toEqual(["a"]);
        expect(ot.rev).toBe(revs.ot);
      }),
    ));

  test("TC-TAG-007 rename to an existing name", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        yield* setTags("LPF1-2", ["b"]);
        const before = yield* snapshot();
        const tags = yield* Tags;
        const err = yield* Effect.flip(
          tags.rename({ board: "LPF1", from: "a", to: "b" }),
        );
        expect((err as { code: string }).code).toBe("tag_exists");
        expect((err as { message: string }).message).toContain("merge");
        yield* expectError(
          tags.rename({ board: "LPF1", from: "a", to: "b" }),
          "tag_exists",
          7,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-TAG-008 rename or merge an unknown tag", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        const before = yield* snapshot();
        const tags = yield* Tags;
        yield* expectError(
          tags.rename({ board: "LPF1", from: "zz", to: "y" }),
          "tag_not_found",
          14,
        );
        yield* expectError(
          tags.merge({ board: "LPF1", tags: ["zz"], into: "a" }),
          "tag_not_found",
          14,
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));
});

describe("tags: merge", () => {
  test("TC-TAG-009 merge moves tickets, deletes old tags, returns changed tickets", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        yield* setTags("LPF1-2", ["b"]);
        yield* setTags("LPF1-3", ["a", "b"]);
        const revs: Record<string, number> = {};
        for (const id of ["LPF1-1", "LPF1-2", "LPF1-3"])
          revs[id] = (yield* getTicket(id)).rev;
        const tags = yield* Tags;
        const changed = yield* tags.merge({
          board: "LPF1",
          tags: ["a", "b"],
          into: "c",
        });
        expect(changed.map((t) => t.id).sort()).toEqual([
          "LPF1-1",
          "LPF1-2",
          "LPF1-3",
        ]);
        for (const id of ["LPF1-1", "LPF1-2", "LPF1-3"]) {
          const t = yield* getTicket(id);
          expect(t.tags).toEqual(["c"]);
          expect(t.rev).toBe((revs[id] ?? 0) + 1);
        }
        expect(yield* tagNames("LPF1")).toEqual(["c"]);
        // One write transaction: a single BEGIN IMMEDIATE (recordStatements spy
        // is a shared helper; the single-transaction rule is also covered by TC-TAG-016).
      }),
    ));

  test("TC-TAG-010 merge into a new target", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        const tags = yield* Tags;
        // OQ-7: merging into a new target is allowed. No code or exit is set.
        yield* tags.merge({ board: "LPF1", tags: ["a"], into: "new" });
        expect((yield* getTicket("LPF1-1")).tags).toEqual(["new"]);
        expect(yield* tagNames("LPF1")).toEqual(["new"]);
      }),
    ));

  test("TC-TAG-011 merge into one of its own sources", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        yield* setTags("LPF1-2", ["b"]);
        const before = yield* snapshot();
        const tags = yield* Tags;
        yield* expectError(
          tags.merge({ board: "LPF1", tags: ["a", "b"], into: "a" }),
          "invalid_input",
          2,
        );
        // Nothing lost or duplicated.
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  const mergeAsB = (board = "LPF1") =>
    Effect.gen(function* () {
      const tags = yield* Tags;
      return yield* tags.merge({
        board,
        tags: ["a"],
        into: "c",
        holder: "agent-b",
      });
    });

  test("TC-TAG-012 merge refused when an affected ticket is claimed", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        yield* setTags("LPF1-2", ["a"]);
        yield* claimAs("LPF1-2", "agent-a");
        const before = yield* snapshot();
        const err = yield* Effect.flip(mergeAsB());
        expect((err as { code: string }).code).toBe("tag_in_use");
        expect((err as { tickets: unknown }).tickets).toEqual([
          { ticket: "LPF1-2", holder: "agent-a" },
        ]);
        yield* expectError(mergeAsB(), "tag_in_use", 23);
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  const kinds: ReadonlyArray<
    readonly [string, "fresh" | "stale" | "own" | "archived"]
  > = [
    ["fresh claim", "fresh"],
    ["stale claim", "stale"],
    ["caller's own claim", "own"],
    ["archived ticket", "archived"],
  ];
  for (const [name, kind] of kinds) {
    test(`TC-TAG-013 the refusal covers every kind of claim: ${name}`, () =>
      withCore(
        Effect.gen(function* () {
          yield* seedF2();
          yield* setTags("LPF1-2", ["a"]);
          const holder = kind === "own" ? "agent-b" : "agent-a";
          yield* claimAs("LPF1-2", holder);
          if (kind === "stale") yield* TestClock.adjust("40 minutes");
          if (kind === "archived") {
            const t = yield* Tickets;
            yield* t.archive("LPF1-2");
          }
          const err = yield* Effect.flip(mergeAsB());
          expect((err as { code: string }).code).toBe("tag_in_use");
          expect((err as { tickets: unknown }).tickets).toEqual([
            { ticket: "LPF1-2", holder },
          ]);
        }),
        { clock: T0 },
      ));
  }

  test("TC-TAG-014 a claimed ticket carrying only the target tag does not block", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        yield* setTags("LPF1-2", ["c"]);
        yield* claimAs("LPF1-2", "agent-a");
        const changed = yield* mergeAsB();
        expect(changed.map((t) => t.id)).toEqual(["LPF1-1"]);
        expect((yield* getTicket("LPF1-1")).tags).toEqual(["c"]);
      }),
    ));

  test("TC-TAG-016 a failed merge changes nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        for (const id of ["LPF1-1", "LPF1-2", "LPF1-3"])
          yield* setTags(id, ["a"]);
        const before = yield* snapshot();
        const exit = yield* Effect.exit(
          mergeAsB().pipe(
            Effect.provide(withFault("tags.merge.after-first-ticket")),
          ),
        );
        expect(exit._tag).toBe("Failure");
        expect(yield* snapshot()).toEqual(before);
      }),
    ));
});
