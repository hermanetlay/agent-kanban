import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Claims, Links, Tags, Tickets } from "../../src/core/index.ts";
import {
  expectFault,
  seedF1,
  seedF2,
  snapshot,
  withCore,
} from "../support/index.ts";

const revOf = (id: string) =>
  Effect.gen(function* () {
    const tickets = yield* Tickets;
    const ticket = (yield* tickets.get({ id })) as { rev: number };
    return ticket.rev;
  });

describe("revisions", () => {
  test("TC-REV-001 a new ticket has rev 1", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const t = yield* tickets.create({ title: "Fix login" });
        expect(t.rev).toBe(1);
      }),
    ));

  test("TC-REV-002 title, body or tag change bumps rev by exactly one", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        expect(yield* revOf("LPF1-1")).toBe(1);

        yield* tickets.update({ id: "LPF1-1", title: "New title" });
        expect(yield* revOf("LPF1-1")).toBe(2);

        yield* tickets.update({ id: "LPF1-1", body: "New body" });
        expect(yield* revOf("LPF1-1")).toBe(3);

        yield* tickets.update({ id: "LPF1-1", tags_add: ["auth"] });
        expect(yield* revOf("LPF1-1")).toBe(4);

        yield* tickets.update({
          id: "LPF1-1",
          title: "All three",
          body: "All three body",
          tags_add: ["bug"],
        });
        expect(yield* revOf("LPF1-1")).toBe(5);
      }),
    ));

  test("TC-REV-003 other changes do not bump rev", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        const claims = yield* Claims;
        const start = yield* revOf("LPF1-2");
        expect(start).toBe(1);

        const ops: readonly [string, Effect.Effect<unknown, unknown, never>][] =
          [
            ["move", tickets.move({ id: "LPF1-2", column: "review" })],
            [
              "reorder",
              tickets.move({
                id: "LPF1-2",
                column: "todo",
                before: "LPF1-3",
              }),
            ],
            [
              "link",
              links.link({
                from: "LPF1-2",
                type: "relates-to",
                to: "LPF1-1",
              }),
            ],
            [
              "unlink",
              links.unlink({
                from: "LPF1-2",
                type: "relates-to",
                to: "LPF1-1",
              }),
            ],
            ["claim", claims.claim({ id: "LPF1-2", holder: "agent-a" })],
            ["re-claim", claims.claim({ id: "LPF1-2", holder: "agent-a" })],
            ["release", claims.release({ id: "LPF1-2", holder: "agent-a" })],
            [
              "claim before force-release",
              claims.claim({ id: "LPF1-2", holder: "agent-a" }),
            ],
            [
              "force-release",
              claims.release({
                id: "LPF1-2",
                holder: "agent-b",
                force: true,
              }),
            ],
            ["archive", tickets.archive({ id: "LPF1-2" })],
          ];
        for (const [op, effect] of ops) {
          yield* effect;
          expect({ op, rev: yield* revOf("LPF1-2") }).toEqual({
            op,
            rev: start,
          });
        }
      }),
    ));

  test("TC-REV-004 tag rename and merge bump rev on exactly the touched tickets", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const tags = yield* Tags;
        for (const id of ["LPF1-1", "LPF1-2"])
          yield* tickets.update({ id, tags_add: ["a"] });
        const initial = {
          one: yield* revOf("LPF1-1"),
          two: yield* revOf("LPF1-2"),
          three: yield* revOf("LPF1-3"),
        };

        yield* tags.rename({ board: "LPF1", old: "a", new: "b" });
        expect(yield* revOf("LPF1-1")).toBe(initial.one + 1);
        expect(yield* revOf("LPF1-2")).toBe(initial.two + 1);
        expect(yield* revOf("LPF1-3")).toBe(initial.three);
        const afterRename = {
          one: yield* revOf("LPF1-1"),
          two: yield* revOf("LPF1-2"),
          three: yield* revOf("LPF1-3"),
        };

        yield* tags.merge({ board: "LPF1", tags: ["b"], into: "c" });
        expect(yield* revOf("LPF1-1")).toBe(afterRename.one + 1);
        expect(yield* revOf("LPF1-2")).toBe(afterRename.two + 1);
        expect(yield* revOf("LPF1-3")).toBe(afterRename.three);
      }),
    ));

  test("TC-REV-005 the bump and the change are one transaction", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        const t0 = (yield* tickets.get({ id: "LPF1-1" })) as {
          title: string;
          body: string;
          rev: number;
        };
        yield* expectFault(
          tickets.update({
            id: "LPF1-1",
            title: "Changed",
            body: "New body",
          }),
        );
        expect(yield* snapshot()).toEqual(before);
        const t1 = (yield* tickets.get({ id: "LPF1-1" })) as {
          title: string;
          body: string;
          rev: number;
        };
        expect(t1.title).toBe(t0.title);
        expect(t1.body).toBe(t0.body);
        expect(t1.rev).toBe(t0.rev);
      }),
      { fault: "tickets.update.after-body" },
    ));

  test("TC-REV-006 no rev check on an agent update", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const exported = yield* tickets.export({ id: "LPF1-1" });
        expect(exported).toContain("rev: 1");

        const first = (yield* tickets.update({
          id: "LPF1-1",
          title: "First agent edit",
        })) as { rev: number };
        expect(first.rev).toBe(2);

        const second = (yield* tickets.update({
          id: "LPF1-1",
          title: "Second agent edit",
        })) as { rev: number };
        expect(second.rev).toBe(3);

        const got = (yield* tickets.get({ id: "LPF1-1" })) as {
          title: string;
          rev: number;
        };
        expect(got.title).toBe("Second agent edit");
        expect(got.rev).toBe(3);
      }),
    ));
});
