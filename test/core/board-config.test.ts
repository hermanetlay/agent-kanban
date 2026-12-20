import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Boards, Tickets } from "../../src/core/index.ts";
import { claimAs, rawSql, seedF1, withCore } from "../support/index.ts";

// tmpKbHome (used by withCore) points XDG_CONFIG_HOME at a temp directory.
const configPath = () =>
  join(process.env.XDG_CONFIG_HOME ?? "", "kb", "config.yaml");
const writeConfig = (text: string) => {
  const file = configPath();
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
};
const removeConfig = () => rmSync(configPath(), { force: true });
const columnsOf = (board: string) =>
  rawSql(
    "select id, name, auto_release from columns where board_id = ? order by position",
    [board],
  );

const CONFIG = `columns:
  - name: Inbox
  - name: Doing
  - name: Shipped
    auto_release: true
`;

describe("board config", () => {
  test("TC-BRD-018 the global config sets default columns and flags for new boards", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        writeConfig(CONFIG);
        const a = yield* boards.create({ name: "Learning Platform FE" });
        const cols = yield* columnsOf(a.board_id);
        expect(cols.map((c) => c.name)).toEqual(["Inbox", "Doing", "Shipped"]);
        expect(cols.map((c) => c.auto_release)).toEqual([0, 0, 1]);
        removeConfig();
        const b = yield* boards.create({ name: "Ops Team" });
        expect((yield* columnsOf(b.board_id)).map((c) => c.id)).toEqual([
          "backlog",
          "todo",
          "in-progress",
          "review",
          "done",
        ]);
      }),
    ));

  test("TC-BRD-019 a config change does not touch existing boards", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        yield* seedF1();
        writeConfig(CONFIG);
        const b = yield* boards.create({ name: "Ops Team" });
        expect((yield* columnsOf("LPF1")).map((c) => c.id)).toEqual([
          "backlog",
          "todo",
          "in-progress",
          "review",
          "done",
        ]);
        expect((yield* columnsOf(b.board_id)).map((c) => c.name)).toEqual([
          "Inbox",
          "Doing",
          "Shipped",
        ]);
      }),
    ));

  test("TC-BRD-020 the config's stale threshold applies to new boards", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        writeConfig("stale_threshold_minutes: 10\n");
        yield* boards.create({ name: "Learning Platform FE" });
        const t = yield* tickets.create({ board: "LPF1", title: "a" });
        yield* claimAs(t.id, "agent-a");
        yield* TestClock.adjust("11 minutes");
        const got = yield* tickets.get({ id: t.id });
        const [boardRow] = yield* rawSql(
          "select stale_threshold_minutes from boards where id = 'LPF1'",
        );
        expect(boardRow?.stale_threshold_minutes).toBe(10);
        expect(got.claim?.stale).toBe(true);

        // Control: a board made without the config uses 30 minutes.
        removeConfig();
        yield* boards.create({ name: "Ops Team" });
        const c = yield* tickets.create({ board: "OT1", title: "b" });
        yield* claimAs(c.id, "agent-a");
        yield* TestClock.adjust("11 minutes");
        const control = yield* tickets.get({ id: c.id });
        const [controlBoard] = yield* rawSql(
          "select stale_threshold_minutes from boards where id = 'OT1'",
        );
        expect(controlBoard?.stale_threshold_minutes).toBe(30);
        expect(control.claim?.stale).toBe(false);
      }),
    ));

  test("TC-BRD-020 a malformed config fails create with invalid_input (OQ-16)", () =>
    withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        writeConfig("stale_threshold_minutes: [unclosed\n");
        const e = yield* Effect.flip(
          boards.create({ name: "Learning Platform FE" }),
        );
        expect(e).toMatchObject({ _tag: "InvalidInput" });
        expect(String((e as { message?: string }).message)).toContain(
          "config.yaml",
        );
        expect(String((e as { message?: string }).message)).toMatch(/line/i);
      }),
    ));

  test("TC-BRD-027 unknown keys in the config warn and do not fail", async () => {
    const warnings: string[] = [];
    await withCore(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const tickets = yield* Tickets;
        writeConfig("stale_threshold_minutes: 10\ncolor: red\n");
        yield* boards.create({ name: "Learning Platform FE" });
        const [b] = yield* rawSql(
          "select stale_threshold_minutes from boards where id = 'LPF1'",
        );
        expect(b?.stale_threshold_minutes).toBe(10);
      }),
      { onWarning: (line) => warnings.push(line) },
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("color");
  });
});
