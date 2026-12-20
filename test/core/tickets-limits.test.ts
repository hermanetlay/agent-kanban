import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Claims, Tickets } from "../../src/core/index.ts";
import { seedF1, snapshot, withCore } from "../support/index.ts";

const tag = (e: unknown) => (e as { _tag: string })._tag;
const KIB = 1024;

describe("size limits", () => {
  // OQ-18
  const cases: [
    string,
    (n: number) => Record<string, unknown>,
    number,
    number,
  ][] = [
    ["title", (n) => ({ title: "t".repeat(n) }), 200, 201],
    [
      "description",
      (n) => ({ title: "x", body: "d".repeat(n) }),
      64 * KIB,
      64 * KIB + 1,
    ],
    ["tag length", (n) => ({ title: "x", tags: ["a".repeat(n)] }), 50, 51],
    [
      "tag count",
      (n) => ({
        title: "x",
        tags: Array.from({ length: n }, (_, i) => `t${i}`),
      }),
      20,
      21,
    ],
  ];
  for (const [name, make, ok, over] of cases) {
    test(`TC-TKT-028 ${name}: ${ok} succeeds, ${over} is invalid_input`, () =>
      withCore(
        Effect.gen(function* () {
          yield* seedF1();
          const tickets = yield* Tickets;
          yield* tickets.create(make(ok) as { title: string });
          const before = yield* snapshot();
          const e = yield* tickets
            .create(make(over) as { title: string })
            .pipe(Effect.flip);
          expect(tag(e)).toBe("InvalidInput");
          expect(yield* snapshot()).toEqual(before);
        }),
      ));
  }

  for (const [ok, over] of [[100, 101]] as const) {
    test(`TC-TKT-028 links: ${ok} succeeds, ${over} is invalid_input`, () =>
      withCore(
        Effect.gen(function* () {
          yield* seedF1();
          const tickets = yield* Tickets;
          const targets: string[] = [];
          for (let i = 0; i < over; i++)
            targets.push((yield* tickets.create({ title: `t${i}` })).id);
          const links = (n: number) =>
            targets.slice(0, n).map((to) => ({ type: "relates-to", to }));
          yield* tickets.create({ title: "ok", links: links(ok) });
          const before = yield* snapshot();
          const e = yield* tickets
            .create({ title: "over", links: links(over) })
            .pipe(Effect.flip);
          expect(tag(e)).toBe("InvalidInput");
          expect(yield* snapshot()).toEqual(before);
        }),
      ));
  }

  test("TC-TKT-028 holder: 200 succeeds, 201 is invalid_input", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const claims = yield* Claims;
        const a = yield* tickets.create({ title: "a" });
        const b = yield* tickets.create({ title: "b" });
        yield* claims.claim({ ticket: a.id, holder: "h".repeat(200) });
        const before = yield* snapshot();
        const e = yield* claims
          .claim({ ticket: b.id, holder: "h".repeat(201) })
          .pipe(Effect.flip);
        expect(tag(e)).toBe("InvalidInput");
        expect(yield* snapshot()).toEqual(before);
      }),
    ));
});
