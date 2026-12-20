import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Boards, Links, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  withCore,
} from "../support/index.ts";

// Markdown export, import and template on a real store (RFC-0002 section 5,
// RFC-0003 section 6). Service shapes follow RFC-0004: text in, text out;
// create and update return { ticket, warnings }.

const exp = (id: string) =>
  Effect.gen(function* () {
    return yield* (yield* Tickets).export({ id });
  });
const create = (text: string, board?: string) =>
  Effect.gen(function* () {
    return yield* (yield* Tickets).createFromMarkdown({ text, board });
  });
const update = (id: string, text: string, force = false) =>
  Effect.gen(function* () {
    return yield* (yield* Tickets).updateFromMarkdown({ id, text, force });
  });
const get = (id: string) =>
  Effect.gen(function* () {
    return yield* (yield* Tickets).get({ id });
  });
const patch = (id: string, fields: Record<string, unknown>) =>
  Effect.gen(function* () {
    return yield* (yield* Tickets).update({ id, ...fields });
  });
const template = (board?: string) =>
  Effect.gen(function* () {
    return yield* (yield* Tickets).template(
      board === undefined ? {} : { board },
    );
  });
const count = Effect.gen(function* () {
  return (yield* snapshot(["tickets"])).tickets?.length ?? 0;
});

const rich = patch("LPF1-3", {
  title: "Fix: login",
  body: "Some body\n\nwith lines",
  tags_add: ["auth", "bug"],
});

describe("markdown export", () => {
  test("TC-MD-001 export writes every key and no claim (integration)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* rich;
        yield* claimAs("LPF1-3", "agent-a");
        const text = yield* exp("LPF1-3");
        const head = text.split("\n---\n")[0] ?? "";
        const keys = head
          .split("\n")
          .map((l) => /^([a-z]+):/.exec(l)?.[1])
          .filter(Boolean);
        expect(keys).toEqual([
          "id",
          "rev",
          "title",
          "column",
          "tags",
          "links",
          "archived",
          "created",
          "updated",
        ]);
        expect(text).not.toContain("claim");
        expect(text).not.toContain("holder");
        expect(text).not.toContain("agent-a");
      }),
    ));

  test("TC-MD-002 link types are exported under their canonical names", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* (yield* Links).link({
          from: "LPF1-1",
          type: "blocks",
          to: "LPF1-3",
        });
        // OQ-17: links pointing at a ticket are exported with the inverse name.
        const text = yield* exp("LPF1-3");
        expect(text).toMatch(/type: depends-on, to: LPF1-1/);
        expect(text).not.toContain("type: blocks");
        const reverse = yield* exp("LPF1-1");
        expect(reverse).toMatch(/type: blocks, to: LPF1-3/);
      }),
    ));

  test("TC-MD-003 export of an archived ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* (yield* Tickets).archive({ id: "LPF1-2" });
        expect(yield* exp("LPF1-2")).toContain("archived: true");
      }),
    ));

  test("TC-MD-029 export of an unknown ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* expectError(exp("LPF1-99"), "ticket_not_found", { exit: 11 });
      }),
    ));

  test("TC-MD-030 export includes uppercase tags as lowercase", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* create("---\ntitle: T\ntags: [Auth, BUG]\n---\nbody");
        expect(yield* exp("LPF1-5")).toContain("tags: [auth, bug]");
      }),
    ));
});

describe("markdown round trip", () => {
  test("TC-MD-004 round trip of an unchanged ticket changes nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* rich;
        const before = yield* snapshot();
        const t0 = yield* get("LPF1-3");
        const r = yield* update("LPF1-3", yield* exp("LPF1-3"));
        expect(r.warnings).toEqual([]);
        const t1 = yield* get("LPF1-3");
        expect(t1.rev).toBe(t0.rev);
        expect(t1.updated).toBe(t0.updated);
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-MD-022 --- and odd text inside the description (integration)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const body = "a\n---\ntitle: x\nb";
        yield* patch("LPF1-1", { body });
        const text = yield* exp("LPF1-1");
        const rev = (yield* get("LPF1-1")).rev;
        yield* update("LPF1-1", text);
        const t = yield* get("LPF1-1");
        expect(t.body).toBe(body);
        expect(t.rev).toBe(rev);
      }),
    ));

  test("TC-MD-023 titles needing YAML quoting (integration)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const title = 'Fix: login # redirect "now"';
        const created = (yield* create(
          `---\ntitle: '${title.replaceAll("'", "''")}'\ntags: ["a-b", "c_d"]\n---\nbody`,
        )).ticket;
        const text = yield* exp(created.id);
        const rev = (yield* get(created.id)).rev;
        const r = yield* update(created.id, text);
        expect(r.warnings).toEqual([]);
        const t = yield* get(created.id);
        expect(t.title).toBe(title);
        expect(t.rev).toBe(rev);
      }),
    ));
});

describe("markdown create", () => {
  test("TC-MD-005 create from markdown with full frontmatter", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const text = [
          "---",
          "id: LPF1-77",
          "rev: 9",
          "title: Full one",
          "column: review",
          "tags: [Auth, bug]",
          "links:",
          "  - { type: depends-on, to: LPF1-1 }",
          "archived: true",
          "created: 2020-01-01T00:00:00Z",
          "updated: 2020-01-01T00:00:00Z",
          "---",
          "The body.",
        ].join("\n");
        const { ticket } = yield* create(text);
        expect(ticket.id).toBe("LPF1-5");
        const t = yield* get("LPF1-5");
        expect(t.rev).toBe(1);
        expect(t.archived).toBe(false);
        expect(t.created).not.toBe("2020-01-01T00:00:00Z");
        expect(t.updated).toBe(t.created);
        expect(t.title).toBe("Full one");
        expect(t.body).toBe("The body.");
        expect(t.tags).toEqual(["auth", "bug"]);
        expect(t.column).toBe("review");
        expect(t.links.map((l) => l.to)).toContain("LPF1-1");
      }),
    ));

  test("TC-MD-006 create from markdown without frontmatter (integration)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const { ticket } = yield* create("# Fix login\nBody text");
        const t = yield* get(ticket.id);
        expect(t.title).toBe("Fix login");
        expect(t.body).toBe("Body text");
      }),
    ));

  test("TC-MD-007 create without a title (integration)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        for (const text of [
          "---\ncolumn: todo\n---\nBody",
          "Just some text",
          yield* template("LPF1"),
        ]) {
          const err = yield* Effect.flip(create(text));
          expect((err as { code: string }).code).toBe("invalid_input");
        }
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-MD-008 create with bad column or links", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const before = yield* snapshot();
        yield* expectError(
          create("---\ntitle: T\ncolumn: nope\n---\nb", "LPF1"),
          "column_not_found",
          { exit: 12 },
        );
        yield* expectError(
          create(
            "---\ntitle: T\nlinks:\n  - { type: relates-to, to: OT1-1 }\n---\nb",
            "LPF1",
          ),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-MD-009 create obeys the board rule", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        yield* expectError(create("---\ntitle: T\n---\nb"), "board_required", {
          exit: 3,
        });
        const { ticket } = yield* create("---\ntitle: T\n---\nb", "OT1");
        expect(ticket.id).toBe("OT1-2");
      }),
    ));
});

describe("markdown update", () => {
  test("TC-MD-010 update replaces what it should", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* patch("LPF1-1", { tags_add: ["a"] });
        const rev = (yield* get("LPF1-1")).rev;
        yield* update("LPF1-1", "---\ntitle: New\ntags: [b]\n---\nNew body");
        const t = yield* get("LPF1-1");
        expect([t.title, t.tags, t.body]).toEqual(["New", ["b"], "New body"]);
        expect(t.rev).toBe(rev + 1);
      }),
    ));

  test("TC-MD-011 a missing title or tags is left alone; the body always replaces", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* patch("LPF1-1", { title: "Keep", tags_add: ["a"], body: "old" });
        yield* update("LPF1-1", "---\ncolumn: backlog\n---\nreplaced");
        let t = yield* get("LPF1-1");
        expect([t.title, t.tags, t.body]).toEqual(["Keep", ["a"], "replaced"]);
        yield* update("LPF1-1", "---\ntags: []\n---\nreplaced");
        t = yield* get("LPF1-1");
        expect(t.tags).toEqual([]);
        yield* update("LPF1-1", "---\ntitle: Keep\n---\n");
        t = yield* get("LPF1-1");
        expect(t.body).toBe("");
      }),
    ));

  test("TC-MD-012 a mismatched id", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        yield* expectError(
          update("LPF1-1", "---\nid: LPF1-2\ntitle: T\n---\nb"),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-MD-013 column, links, archived do not change the ticket; one warning each", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const before = yield* snapshot();
        const t0 = yield* get("LPF1-1");
        const differing = `---\ntitle: ${t0.title}\ncolumn: done\nlinks:\n  - { type: relates-to, to: LPF1-2 }\narchived: true\n---\n${t0.body}`;
        const r1 = yield* update("LPF1-1", differing);
        expect(r1.warnings.length).toBe(3);
        expect(yield* snapshot()).toEqual(before);
        const same = yield* update("LPF1-1", yield* exp("LPF1-1"));
        expect(same.warnings).toEqual([]);
      }),
    ));

  test("TC-MD-020 / TC-REL-021 unknown keys are ignored with a warning and not stored (NFR5)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const keys = "priority: high\nfuturekey: 1";
        const c = yield* create(`---\ntitle: T\n${keys}\n---\nb`);
        expect(c.warnings.length).toBe(2);
        const u = yield* update("LPF1-1", `---\ntitle: U\n${keys}\n---\nb`);
        expect(u.warnings.length).toBe(2);
        for (const id of [c.ticket.id, "LPF1-1"]) {
          const text = yield* exp(id);
          expect(text).not.toContain("priority");
          expect(text).not.toContain("futurekey");
        }
      }),
    ));
});

describe("markdown rev check", () => {
  const stale = Effect.gen(function* () {
    yield* seedF2();
    const text = yield* exp("LPF1-1");
    yield* patch("LPF1-1", { title: "Changed by agent" });
    return text;
  });

  test("TC-MD-014 a matching rev succeeds and returns the new rev", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const text = (yield* exp("LPF1-1")).replace(
          /\n---\n[\s\S]*$/,
          "\n---\nedited\n",
        );
        const r = yield* update("LPF1-1", text);
        expect(r.ticket.rev).toBe(2);
      }),
    ));

  test("TC-MD-015 a stale rev fails with ticket_changed", () =>
    withCore(
      Effect.gen(function* () {
        const text = yield* stale;
        const before = yield* snapshot();
        const err = yield* Effect.flip(update("LPF1-1", text));
        expect((err as { code: string }).code).toBe("ticket_changed");
        expect(err).toMatchObject({ expected_rev: 1, current_rev: 2 });
        yield* expectError(update("LPF1-1", text), "ticket_changed", {
          exit: 24,
          fields: { expected_rev: 1, current_rev: 2 },
        });
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-MD-016 --force skips the check", () =>
    withCore(
      Effect.gen(function* () {
        const text = (yield* stale).replace(/title: .*/, "title: From file");
        const r = yield* update("LPF1-1", text, true);
        expect(r.ticket.rev).toBe(3);
        expect((yield* get("LPF1-1")).title).toBe("From file");
      }),
    ));

  test("TC-MD-017 no rev in the file skips the check", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* patch("LPF1-1", { title: "two" });
        yield* patch("LPF1-1", { title: "three" });
        expect((yield* get("LPF1-1")).rev).toBe(3);
        const r = yield* update("LPF1-1", "---\ntitle: four\n---\nnew body");
        expect(r.ticket.rev).toBe(4);
      }),
    ));

  test("TC-MD-018 moves, links and claims during the edit do not conflict", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const text = yield* exp("LPF1-1");
        yield* (yield* Tickets).move({ id: "LPF1-1", column: "todo" });
        yield* (yield* Links).link({
          from: "LPF1-1",
          type: "relates-to",
          to: "LPF1-2",
        });
        yield* claimAs("LPF1-1", "agent-a");
        const r = yield* update(
          "LPF1-1",
          text.replace(/\n---\n[\s\S]*$/, "\n---\nchanged\n"),
        );
        expect(r.ticket.rev).toBe(2);
        const t = yield* get("LPF1-1");
        expect(t.column).toBe("todo");
        expect(t.links.length).toBe(1);
        expect(t.claim?.holder).toBe("agent-a");
      }),
    ));

  test("TC-MD-019 a tag change meanwhile does conflict", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const text = yield* exp("LPF1-1");
        yield* patch("LPF1-1", { tags_add: ["x"] });
        const before = yield* snapshot();
        yield* expectError(
          update("LPF1-1", text.replace(/\n---\n[\s\S]*$/, "\n---\nchanged\n")),
          "ticket_changed",
          { exit: 24 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));
});

describe("markdown template", () => {
  test("TC-MD-026 template with a board", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const boards = yield* Boards;
        yield* boards.addColumn({ board: "LPF1", name: "qa" });
        const text = yield* template("LPF1");
        expect(text).toContain(
          "one of: backlog, todo, in-progress, review, done, qa",
        );
        expect(text).toContain("# column: backlog");
        for (const t of ["depends-on", "blocks", "relates-to"])
          expect(text).toContain(t);
        expect(text).not.toMatch(/^(id|rev|created|updated):/m);
      }),
    ));

  test("TC-MD-027 template board choice", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        expect(yield* template()).toContain(
          "backlog, todo, in-progress, review, done",
        );
        const boards = yield* Boards;
        const ot = yield* boards.create({ name: "Ops Team" });
        expect(ot.board_id).toBe("OT1");
        expect(yield* template()).toContain("<column id>");
        expect(yield* template("OT1")).toContain("backlog");
        // OQ-17: an unknown board is still an error.
        yield* expectError(template("ZZZ9"), "board_not_found", { exit: 10 });
      }),
    ));

  test("TC-MD-028 the template imports once a title is added", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const text = (yield* template("LPF1")).replace(
          /^title:.*$/m,
          "title: My title",
        );
        const { ticket } = yield* create(text);
        const t = yield* get(ticket.id);
        expect(t.title).toBe("My title");
        expect(t.body).toBe("Describe the work here.");
        expect(t.tags).toEqual([]);
        expect(t.links).toEqual([]);
        expect(yield* count).toBe(1);
      }),
    ));
});
