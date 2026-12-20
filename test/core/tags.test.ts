import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Query, Tags, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  expectFault,
  rawSql,
  seedF2,
  seedF3,
  snapshot,
  T0,
  withClock,
  withCore,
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
    const cur = ((yield* t.get({ id })) as { tags: string[] }).tags;
    const remove = cur.filter((x) => !tags.includes(x));
    const add = tags.filter((x) => !cur.includes(x));
    if (remove.length === 0 && add.length === 0) return yield* t.get({ id });
    return yield* t.update({
      id,
      ...(add.length > 0 ? { tags_add: add } : {}),
      ...(remove.length > 0 ? { tags_remove: remove } : {}),
    });
  });

const getTicket = (id: string) =>
  Effect.gen(function* () {
    const t = yield* Tickets;
    return yield* t.get({ id });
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
        const before = ((yield* getTicket("OT1-1")) as { rev: number }).rev;
        const tags = yield* Tags;
        yield* tags.rename({ board: "LPF1", old: "auth", new: "ui" });
        const ot = (yield* getTicket("OT1-1")) as {
          tags: string[];
          rev: number;
        };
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
        const r = (yield* q.list({ board: "LPF1", tags: ["auth"] })) as {
          tickets: { id: string }[];
        };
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
          tags.rename({ board, old: "a", new: "b" }),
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
        const rows = yield* rawSql("SELECT * FROM tags WHERE tag = 'x'");
        expect(rows).toEqual([]);
      }),
    ));

  test("TC-TAG-017 tag names: allowed characters and length", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        // Decided 2026-12-20 (OQ-44): a tag is 1 to 50 characters from a-z, 0-9,
        // `-` and `_`, after lowercasing. Anything else is invalid_input, no row.
        const rejected = [
          "",
          "   ",
          "a b",
          "a,b",
          "a]b",
          "a:b",
          "c#d",
          "a.b",
          "caf\u00e9",
        ];
        for (const name of rejected) {
          const before = yield* snapshot(["tags"]);
          yield* expectError(setTags("LPF1-1", [name]), "invalid_input", 2);
          expect(yield* snapshot(["tags"])).toEqual(before);
        }

        // Letters, digits, `-` and `_` are accepted; upper case is lowercased.
        yield* setTags("LPF1-1", ["a-b_c1", "Auth-2"]);
        const names = yield* tagNames("LPF1");
        expect(names).toContain("a-b_c1");
        expect(names).toContain("auth-2");
        yield* setTags("LPF1-1", []);

        // Decided by OQ-18: over the 50-char limit is invalid_input, no row.
        for (const name of ["x".repeat(51), "x".repeat(1000)]) {
          const before = yield* snapshot(["tags"]);
          yield* expectError(setTags("LPF1-1", [name]), "invalid_input", 2);
          expect(yield* snapshot(["tags"])).toEqual(before);
        }

        // A 50-character tag is at the limit and is accepted.
        const max = "x".repeat(50);
        yield* setTags("LPF1-1", [max]);
        expect(yield* tagNames("LPF1")).toContain(max);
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
          one: ((yield* getTicket("LPF1-1")) as { rev: number }).rev,
          two: ((yield* getTicket("LPF1-2")) as { rev: number }).rev,
          ot: ((yield* getTicket("OT1-1")) as { rev: number }).rev,
        };
        const tags = yield* Tags;
        yield* tags.rename({ board: "LPF1", old: "a", new: "b" });
        const one = (yield* getTicket("LPF1-1")) as {
          tags: string[];
          rev: number;
        };
        const two = (yield* getTicket("LPF1-2")) as {
          tags: string[];
          rev: number;
        };
        const ot = (yield* getTicket("OT1-1")) as {
          tags: string[];
          rev: number;
        };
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
          tags.rename({ board: "LPF1", old: "a", new: "b" }),
        );
        expect((err as { code: string }).code).toBe("tag_exists");
        expect((err as { message: string }).message).toContain("merge");
        yield* expectError(
          tags.rename({ board: "LPF1", old: "a", new: "b" }),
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
          tags.rename({ board: "LPF1", old: "zz", new: "y" }),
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
        // Archived tickets are still changed and reported by merge (OQ-55).
        yield* (yield* Tickets).archive({ id: "LPF1-2" });
        const revs: Record<string, number> = {};
        for (const id of ["LPF1-1", "LPF1-2", "LPF1-3"])
          revs[id] = ((yield* getTicket(id)) as { rev: number }).rev;
        const tags = yield* Tags;
        const changed = (yield* tags.merge({
          board: "LPF1",
          tags: ["a", "b"],
          into: "c",
        })) as { id: string }[];
        expect(changed.map((t) => t.id).sort()).toEqual([
          "LPF1-1",
          "LPF1-2",
          "LPF1-3",
        ]);
        for (const id of ["LPF1-1", "LPF1-2", "LPF1-3"]) {
          const t = (yield* getTicket(id)) as { tags: string[]; rev: number };
          expect(t.tags).toEqual(["c"]);
          expect(t.rev).toBe((revs[id] ?? 0) + 1);
        }
        expect(yield* tagNames("LPF1")).toEqual(["c"]);
        const archived = (yield* getTicket("LPF1-2")) as {
          archived: boolean;
          rank: string;
        };
        expect(archived.archived).toBe(true);
        expect(archived.rank).toBe("-1");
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
        expect(
          ((yield* getTicket("LPF1-1")) as { tags: string[] }).tags,
        ).toEqual(["new"]);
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
      return yield* tags.merge({ board, tags: ["a"], into: "c" });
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
            yield* t.archive({ id: "LPF1-2" });
          }
          const err = yield* Effect.flip(mergeAsB());
          expect((err as { code: string }).code).toBe("tag_in_use");
          expect((err as { tickets: unknown }).tickets).toEqual([
            { ticket: "LPF1-2", holder },
          ]);
        }).pipe(withClock(T0)),
      ));
  }

  test("TC-TAG-014 a claimed ticket carrying only the target tag does not block", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* setTags("LPF1-1", ["a"]);
        yield* setTags("LPF1-2", ["c"]);
        yield* claimAs("LPF1-2", "agent-a");
        const changed = (yield* mergeAsB()) as { id: string }[];
        expect(changed.map((t) => t.id)).toEqual(["LPF1-1"]);
        expect(
          ((yield* getTicket("LPF1-1")) as { tags: string[] }).tags,
        ).toEqual(["c"]);
      }),
    ));

  test("TC-TAG-016 a failed merge changes nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        for (const id of ["LPF1-1", "LPF1-2", "LPF1-3"])
          yield* setTags(id, ["a"]);
        const before = yield* snapshot();
        const tags = yield* Tags;
        yield* expectFault(
          tags.merge({ board: "LPF1", tags: ["a"], into: "c" }),
        );
        expect(yield* snapshot()).toEqual(before);
      }),
      { fault: "tags.merge.after-first-ticket" },
    ));
});
