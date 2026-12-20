import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { cliCommandTree } from "../../src/adapters/cli/index.ts";
import { Boards, Export, Links, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  withCore,
} from "../support/index.ts";
import { tmpDirTracked } from "../support/tmp.ts";

const tmp = () => tmpDirTracked("kb-exp-");
const files = (to: string, board = "LPF1") =>
  readdirSync(join(to, board)).filter((f) => f !== "README.md");
const countIn = (column: string, count: number) =>
  new RegExp(
    [
      `\\|\\s*${column}\\s*\\|\\s*${count}\\s*\\|`,
      `\\b${column}\\b[*_]*\\s*[:=]\\s*[*_]*${count}\\b`,
      `\\b${column}\\b[*_]*\\s*\\(\\s*${count}\\s*\\)`,
    ].join("|"),
  );

const seedExport = Effect.gen(function* () {
  yield* seedF2();
  const tickets = yield* Tickets;
  const links = yield* Links;
  yield* tickets.update({ id: "LPF1-1", tags_add: ["ui"] });
  yield* links.link({ from: "LPF1-1", type: "depends-on", to: "LPF1-2" });
  yield* claimAs("LPF1-2", "agent-zed");
  yield* tickets.archive({ id: "LPF1-3" });
});

describe("export", () => {
  test("TC-BAK-020 export writes the board folder", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedExport;
        const exp = yield* Export;
        const to = tmp();
        yield* exp.board({ board: "LPF1", to });
        const readme = readFileSync(join(to, "LPF1", "README.md"), "utf8");
        expect(readme).toContain("Learning Platform FE");
        expect(readme).toContain("LPF1");
        const order = ["backlog", "todo", "in-progress", "done"].map((c) =>
          readme.indexOf(c),
        );
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        for (const [column, count] of [
          ["backlog", 1],
          ["todo", 1],
          ["in-progress", 1],
          ["review", 0],
          ["done", 0],
        ] as const)
          expect(readme).toMatch(countIn(column, count));
        const f = files(to);
        expect(f).toHaveLength(3); // LPF1-3 archived
        expect(f.every((n) => /^LPF1-\d+-.+\.md$/.test(n))).toBe(true);
        expect(f.some((n) => n.startsWith("LPF1-3-"))).toBe(false);
      }),
    ));

  test("TC-BAK-021 export board argument", async () => {
    await withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const exp = yield* Export;
        yield* expectError(
          exp.board({ board: undefined as never, to: tmp() }),
          "board_required",
          3,
        );
      }),
    );
    await withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const exp = yield* Export;
        yield* expectError(
          exp.board({ board: undefined as never, to: tmp() }),
          "board_required",
          3,
        );
        yield* expectError(
          exp.board({ board: "ZZZ9", to: tmp() }),
          "board_not_found",
          10,
        );
      }),
    );
  });

  test("TC-BAK-022 each file equals kb ticket export", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const exp = yield* Export;
        const tickets = yield* Tickets;
        const to = tmp();
        yield* exp.board({ board: "LPF1", to });
        for (const name of files(to)) {
          const id = /^(LPF1-\d+)-/.exec(name)?.[1] as string;
          const text = readFileSync(join(to, "LPF1", name), "utf8");
          expect(text).toBe(yield* tickets.export({ id }));
          const rev = ((yield* tickets.get({ id })) as { rev: number }).rev;
          yield* tickets.updateFromMarkdown({ id, text });
          expect(((yield* tickets.get({ id })) as { rev: number }).rev).toBe(
            rev,
          );
        }
        const first = readFileSync(
          join(to, "LPF1", files(to)[0] as string),
          "utf8",
        );
        const before = (
          (yield* rawSql("SELECT count(*) AS n FROM tickets"))[0] as {
            n: number;
          }
        ).n;
        yield* tickets.createFromMarkdown({
          board: "LPF1",
          text: first.replace(/^id:.*\n/m, "").replace(/^rev:.*\n/m, ""),
        });
        expect(
          (
            (yield* rawSql("SELECT count(*) AS n FROM tickets"))[0] as {
              n: number;
            }
          ).n,
        ).toBe(before + 1);
      }),
    ));

  test("TC-BAK-023 --include-archived", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedExport;
        const exp = yield* Export;
        const to = tmp();
        yield* exp.board({ board: "LPF1", to, includeArchived: true });
        const name = files(to).find((n) => n.startsWith("LPF1-3-"));
        expect(name).toBeDefined();
        expect(
          readFileSync(join(to, "LPF1", name as string), "utf8"),
        ).toContain("archived: true");
      }),
    ));

  test("TC-BAK-024 no claim data in an export", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedExport;
        const exp = yield* Export;
        const claim = (yield* rawSql(
          "SELECT holder, claimed_at FROM claims",
        ))[0] as { holder: string; claimed_at: string };
        const to = tmp();
        yield* exp.board({ board: "LPF1", to, includeArchived: true });
        for (const n of readdirSync(join(to, "LPF1"))) {
          const text = readFileSync(join(to, "LPF1", n), "utf8");
          expect(text).not.toContain(claim.holder);
          expect(text).not.toContain(claim.claimed_at);
        }
      }),
    ));

  test("TC-BAK-026 slugs and an empty board", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const boards = yield* Boards;
        const exp = yield* Export;
        // 300-char title is over the 200-char limit (OQ-18 / B14); use the max valid length.
        for (const title of ["日本語", "!!!", "x".repeat(200)])
          yield* tickets.create({ board: "LPF1", title });
        yield* boards.create({ name: "Empty Board" });
        const to = tmp();
        yield* exp.board({ board: "LPF1", to });
        const f = files(to);
        expect(new Set(f).size).toBe(f.length);
        for (const n of f) {
          expect(n).toMatch(/^LPF1-\d+/);
          expect(Buffer.byteLength(n)).toBeLessThanOrEqual(255);
        }
        const emptyId = ((yield* boards.list()) as { id: string }[])[1]
          ?.id as string;
        yield* exp.board({ board: emptyId, to });
        const emptyReadme = join(to, emptyId, "README.md");
        expect(existsSync(emptyReadme)).toBe(true);
        const emptyText = readFileSync(emptyReadme, "utf8");
        for (const column of [
          "backlog",
          "todo",
          "in-progress",
          "review",
          "done",
        ])
          expect(emptyText).toMatch(countIn(column, 0));
        expect(files(to, emptyId)).toHaveLength(0);
      }),
    ));

  test("TC-BAK-028 no whole-board import", () => {
    const names = JSON.stringify(cliCommandTree());
    expect(names).not.toMatch(/"import"/);
    expect(names).toContain("--from");
  });
});
