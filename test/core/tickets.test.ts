import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Claims, Links, Query, Tickets } from "../../src/core/index.ts";
import {
  claimAs,
  expectError,
  expectFault,
  rawSql,
  seedF1,
  seedF2,
  seedF3,
  snapshot,
  T0,
  withCore,
} from "../support/index.ts";

const tag = (e: unknown) => (e as { _tag: string })._tag;
const ids = (r: { tickets: { id: string }[] }) => r.tickets.map((t) => t.id);
const rows = <T>(sql: string, params: unknown[] = []) =>
  rawSql(sql, params) as Effect.Effect<T[], unknown, never>;

describe("tickets", () => {
  test("TC-TKT-001 create a ticket with defaults", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const t = yield* tickets.create({ title: "Fix login" });
        expect(t.id).toBe("LPF1-1");
        expect(t.rev).toBe(1);
        expect(t.created).toBe(t.updated);
        // Default column is the first one (OQ-6); no tags, no links.
        expect(t.column).toBe("backlog");
        expect(t.tags).toEqual([]);
        expect(t.links).toEqual([]);
        const body = yield* rows<{ body: string }>(
          "SELECT body FROM ticket_bodies WHERE ticket_id = 'LPF1-1'",
        );
        expect(body).toEqual([{ body: "" }]);
        const board = yield* rows<{ next_number: number }>(
          "SELECT next_number FROM boards WHERE id = 'LPF1'",
        );
        expect(board[0]?.next_number).toBe(1);
        // With neither before nor after, a new ticket goes to the top of its column.
        const second = yield* tickets.create({ title: "Second" });
        const query = yield* Query;
        const backlog = yield* query.list({ board: "LPF1", column: "backlog" });
        expect(ids(backlog)).toEqual([second.id, t.id]);
      }),
    ));

  test("TC-TKT-001 atomicity: a fault after the ticket insert leaves nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        yield* expectFault(tickets.create({ title: "Fix login" }));
        expect(yield* snapshot()).toEqual(before);
      }),
      { fault: "tickets.create.after-ticket-insert" },
    ));

  test("TC-TKT-002 numbers go up in order and are per board", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const tickets = yield* Tickets;
        const a = yield* tickets.create({ board: "LPF1", title: "a" });
        const b = yield* tickets.create({ board: "LPF1", title: "b" });
        const c = yield* tickets.create({ board: "OT1", title: "c" });
        expect([a.id, b.id, c.id]).toEqual(["LPF1-5", "LPF1-6", "OT1-2"]);
      }),
    ));

  test("TC-TKT-003 create into a chosen column and position", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const query = yield* Query;
        const old = yield* snapshot(["tickets"]);
        const top = yield* tickets.create({
          title: "top",
          column: "todo",
          before: "LPF1-2",
        });
        const mid = yield* tickets.create({
          title: "mid",
          column: "todo",
          after: "LPF1-2",
          // between LPF1-2 and LPF1-3 is expressed by `after` the first one.
        });
        const bottom = yield* tickets.create({
          title: "bottom",
          column: "todo",
          after: "LPF1-3",
        });
        const empty = yield* tickets.create({ title: "rev", column: "review" });
        const list = yield* query.list({ board: "LPF1", column: "todo" });
        expect(ids(list)).toEqual([
          top.id,
          "LPF1-2",
          mid.id,
          "LPF1-3",
          bottom.id,
        ]);
        const rev = yield* query.list({ board: "LPF1", column: "review" });
        expect(ids(rev)).toEqual([empty.id]);
        const now = yield* snapshot(["tickets"]);
        const keep = (r: { id: string }) =>
          ["LPF1-1", "LPF1-2", "LPF1-3", "LPF1-4"].includes(r.id);
        expect((now.tickets as { id: string }[]).filter(keep)).toEqual(
          (old.tickets as { id: string }[]).filter(keep),
        );
        // A neighbour outside the target column is invalid_input.
        const before = yield* snapshot();
        yield* expectError(
          tickets.create({
            title: "bad",
            column: "todo",
            before: "LPF1-4",
          }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-TKT-004 create with body, tags and links in one transaction", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const t = yield* tickets.create({
          title: "x",
          body: "details",
          tags: ["Auth", "bug"],
          links: [{ type: "is-blocked-by", to: "LPF1-1" }],
        });
        const body = yield* rows<{ body: string }>(
          "SELECT body FROM ticket_bodies WHERE ticket_id = ?",
          [t.id],
        );
        expect(body[0]?.body).toBe("details");
        const tags = yield* rows<{ tag: string }>(
          "SELECT tag FROM tags WHERE ticket_id = ? ORDER BY tag",
          [t.id],
        );
        expect(tags.map((r) => r.tag)).toEqual(["auth", "bug"]);
        const links = yield* rows("SELECT * FROM links WHERE to_id = ?", [
          t.id,
        ]);
        expect(links.length).toBe(1);
        expect(t.rev).toBe(1);
      }),
    ));

  test("TC-TKT-005 a failed create leaves nothing behind", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        const cross = yield* tickets
          .create({
            board: "LPF1",
            title: "x",
            links: [{ type: "is-blocked-by", to: "OT1-1" }],
          })
          .pipe(Effect.flip);
        expect(tag(cross)).toBe("InvalidInput");
        const missing = yield* tickets
          .create({
            board: "LPF1",
            title: "x",
            links: [{ type: "is-blocked-by", to: "LPF1-99" }],
          })
          .pipe(Effect.flip);
        expect(tag(missing)).toBe("TicketNotFound");
        expect(yield* snapshot()).toEqual(before);
        yield* expectFault(
          tickets.create({
            board: "LPF1",
            title: "x",
            links: [{ type: "is-blocked-by", to: "LPF1-1" }],
          }),
        );
        expect(yield* snapshot()).toEqual(before);
      }),
      // seedF3 creates 5 tickets through Tickets.create (each checks this
      // point); the invalid-link calls above abort before the check, so the
      // target create is the 6th check.
      { fault: { point: "tickets.create.after-links", nth: 6 } },
    ));

  test("TC-TKT-006 title is required", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const e1 = yield* tickets.create({ title: "" }).pipe(Effect.flip);
        const e2 = yield* tickets
          .create({} as unknown as { title: string })
          .pipe(Effect.flip);
        expect(tag(e1)).toBe("InvalidInput");
        expect(tag(e2)).toBe("InvalidInput");
        const n = yield* rows<{ c: number }>(
          "SELECT count(*) AS c FROM tickets",
        );
        expect(n[0]?.c).toBe(0);
        const b = yield* rows<{ next_number: number }>(
          "SELECT next_number FROM boards WHERE id = 'LPF1'",
        );
        expect(b[0]?.next_number).toBe(0);
      }),
    ));

  test("TC-TKT-007 create with an unknown column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const e = yield* tickets
          .create({ title: "x", column: "nope" })
          .pipe(Effect.flip);
        expect(tag(e)).toBe("ColumnNotFound"); // column_not_found, exit 12 (errors.md §2)
        const b = yield* rows<{ next_number: number }>(
          "SELECT next_number FROM boards WHERE id = 'LPF1'",
        );
        expect(b[0]?.next_number).toBe(0);
        expect((yield* rows("SELECT 1 FROM tickets")).length).toBe(0);
      }),
    ));

  test("TC-TKT-008 get returns the full ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.update({
          id: "LPF1-3",
          body: "the body",
          tags_add: ["auth"],
        });
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        yield* claimAs("LPF1-3", "agent-a");
        yield* TestClock.adjust("40 minutes");
        const t3 = yield* tickets.get({ id: "LPF1-3" });
        expect(t3.id).toBe("LPF1-3");
        expect(t3.board).toBe("LPF1");
        expect(t3.rev).toBe(2);
        expect(t3.body).toBe("the body");
        expect(t3.tags).toEqual(["auth"]);
        expect(t3.links).toContainEqual({
          type: "is-blocked-by",
          to: "LPF1-1",
        });
        expect(t3.claim?.holder).toBe("agent-a");
        expect(t3.claim?.claimed_at).toBe(T0);
        expect(t3.claim?.stale).toBe(true);
        const t1 = yield* tickets.get({ id: "LPF1-1" });
        expect(t1.links).toContainEqual({ type: "blocks", to: "LPF1-3" });
      }),
    ));

  test("TC-TKT-009 unknown ticket ID on every ticket operation", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const claims = yield* Claims;
        const links = yield* Links;
        const before = yield* snapshot();
        const missing = "LPF1-99";
        const ops: Record<string, Effect.Effect<unknown, unknown, never>> = {
          get: tickets.get({ id: missing }),
          update: tickets.update({ id: missing, title: "x" }),
          move: tickets.move({ id: missing, column: "todo" }),
          archive: tickets.archive({ id: missing }),
          purge: tickets.purge({ id: missing }),
          claim: claims.claim({ id: missing, holder: "agent-a" }),
          release: claims.release({ id: missing, holder: "agent-a" }),
          forceRelease: claims.release({
            id: missing,
            holder: "agent-b",
            force: true,
          }),
          history: claims.history({ id: missing }),
          linkFrom: links.link({
            from: missing,
            type: "blocks",
            to: "LPF1-1",
          }),
          linkTo: links.link({
            from: "LPF1-1",
            type: "blocks",
            to: missing,
          }),
          unlink: links.unlink({
            from: missing,
            type: "blocks",
            to: "LPF1-1",
          }),
          export: tickets.export({ id: missing }),
          updateFromMarkdown: tickets.updateFromMarkdown({
            id: missing,
            text: "---\ntitle: x\n---\nbody",
          }),
        };
        for (const op of Object.values(ops)) {
          yield* expectError(op, "ticket_not_found", { exit: 11 });
        }
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-TKT-010 malformed ticket ID or unknown board prefix", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        for (const id of ["abc", "LPF1-0", "LPF1-x"]) {
          const e = yield* tickets.get({ id }).pipe(Effect.flip);
          expect([id, tag(e)]).toEqual([id, "InvalidInput"]);
        }
        const z = yield* tickets.get({ id: "ZZ9-1" }).pipe(Effect.flip);
        expect(tag(z)).toBe("TicketNotFound");
        const lower = yield* tickets.get({ id: "lpf1-1" }); // OQ-19: case-insensitive
        expect(lower.id).toBe("LPF1-1");
      }),
    ));

  test("TC-TKT-011 update title, body and tags in one change", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* TestClock.adjust("5 minutes");
        const t = yield* tickets.update({
          id: "LPF1-1",
          title: "New",
          body: "B",
          tags_add: ["a"],
        });
        expect(t.title).toBe("New");
        expect(t.body).toBe("B");
        expect(t.tags).toEqual(["a"]);
        expect(t.rev).toBe(2);
        expect(Date.parse(t.updated) - Date.parse(t.created)).toBe(5 * 60_000);
      }),
    ));

  test("TC-TKT-012 an update that changes nothing does nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const cur = yield* tickets.get({ id: "LPF1-1" });
        yield* TestClock.adjust("10 minutes");
        const before = yield* snapshot();
        const t = yield* tickets.update({
          id: "LPF1-1",
          title: cur.title,
          body: cur.body,
        });
        expect(t.rev).toBe(cur.rev);
        expect(t.updated).toBe(cur.updated);
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-TKT-013 tags: add, remove, lowercase, no duplicates", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const tagsOf = (t: { tags: readonly string[] }) => [...t.tags];
        let t = yield* tickets.update({ id: "LPF1-1", tags_add: ["Auth"] });
        expect(tagsOf(t)).toEqual(["auth"]);
        expect(t.rev).toBe(2);
        t = yield* tickets.update({ id: "LPF1-1", tags_add: ["Auth"] });
        expect(tagsOf(t)).toEqual(["auth"]);
        expect(t.rev).toBe(2);
        t = yield* tickets.update({ id: "LPF1-1", tags_add: ["bug"] });
        expect(t.rev).toBe(3);
        t = yield* tickets.update({ id: "LPF1-1", tags_remove: ["auth"] });
        expect(tagsOf(t)).toEqual(["bug"]);
        expect(t.rev).toBe(4);
        // errors.md §2: removing a tag the ticket lacks succeeds with no change.
        t = yield* tickets.update({
          id: "LPF1-1",
          tags_remove: ["missing"],
        });
        expect(t.rev).toBe(4);
      }),
    ));

  test("TC-TKT-014 changing a title keeps the ID and links", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-3" });
        const t = yield* tickets.update({ id: "LPF1-1", title: "Renamed" });
        expect(t.id).toBe("LPF1-1");
        expect(
          JSON.stringify((yield* tickets.get({ id: "LPF1-3" })).links),
        ).toContain("LPF1-1");
        expect(
          JSON.stringify((yield* tickets.get({ id: "LPF1-1" })).links),
        ).toContain("LPF1-3");
      }),
    ));

  test("TC-TKT-015 two tickets can have the same title", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const a = yield* tickets.create({ title: "Fix login" });
        const b = yield* tickets.create({ title: "Fix login" });
        expect([a.id, b.id]).toEqual(["LPF1-1", "LPF1-2"]);
      }),
    ));

  test("TC-TKT-016 move to another column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const before = (yield* snapshot(["tickets"])).tickets as Record<
          string,
          unknown
        >[];
        yield* tickets.move({ id: "LPF1-1", column: "review" });
        const after = (yield* snapshot(["tickets"])).tickets as Record<
          string,
          unknown
        >[];
        for (const [i, row] of after.entries()) {
          const old = before[i] as Record<string, unknown>;
          if (row.id === "LPF1-1") {
            expect(row.column_id).toBe("review");
            expect({ ...row, column_id: 0, rank: 0 }).toEqual({
              ...old,
              column_id: 0,
              rank: 0,
            });
          } else {
            expect(row).toEqual(old);
          }
        }
      }),
    ));

  test("TC-TKT-017 reorder within a column", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const query = yield* Query;
        const order = () =>
          query.list({ board: "LPF1", column: "todo" }).pipe(Effect.map(ids));
        yield* tickets.move({ id: "LPF1-3", before: "LPF1-2" });
        expect(yield* order()).toEqual(["LPF1-3", "LPF1-2"]);
        yield* tickets.move({ id: "LPF1-3", after: "LPF1-2" });
        expect(yield* order()).toEqual(["LPF1-2", "LPF1-3"]);
        const before = (yield* snapshot(["tickets"])).tickets as {
          id: string;
        }[];
        // Neither before nor after: to the bottom of its column.
        yield* tickets.move({ id: "LPF1-3" });
        expect(yield* order()).toEqual(["LPF1-2", "LPF1-3"]);
        const after = (yield* snapshot(["tickets"])).tickets as {
          id: string;
        }[];
        const changed = after.filter(
          (r, i) => JSON.stringify(r) !== JSON.stringify(before[i]),
        );
        expect(changed.map((r) => r.id)).toEqual(["LPF1-3"]);
      }),
    ));

  test("TC-TKT-018 move to an empty column, to the top and to the bottom", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const query = yield* Query;
        yield* tickets.move({ id: "LPF1-1", column: "review" });
        expect(
          ids(yield* query.list({ board: "LPF1", column: "review" })),
        ).toEqual(["LPF1-1"]);
        yield* tickets.move({ id: "LPF1-4", column: "todo", before: "LPF1-2" });
        expect(
          ids(yield* query.list({ board: "LPF1", column: "todo" })),
        ).toEqual(["LPF1-4", "LPF1-2", "LPF1-3"]);
        yield* tickets.move({ id: "LPF1-4", column: "todo" });
        expect(
          ids(yield* query.list({ board: "LPF1", column: "todo" })),
        ).toEqual(["LPF1-2", "LPF1-3", "LPF1-4"]);
      }),
    ));

  test("TC-TKT-019 bad before or after reference", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const before = yield* snapshot();
        // OQ-35 and OQ-9 are decided: ticket_not_found / invalid_input.
        yield* expectError(
          tickets.move({ id: "LPF1-3", before: "LPF1-99" }),
          "ticket_not_found",
          { exit: 11 },
        );
        yield* expectError(
          tickets.move({ id: "LPF1-3", column: "todo", before: "LPF1-4" }),
          "invalid_input",
          { exit: 2 },
        );
        yield* expectError(
          tickets.move({ id: "LPF1-3", before: "LPF1-3" }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-TKT-029 archived tickets cannot be moved or used as neighbours (OQ-55)", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.archive({ id: "LPF1-2" });
        const before = yield* snapshot();
        yield* expectError(
          tickets.move({ id: "LPF1-2", column: "backlog" }),
          "invalid_input",
          { exit: 2 },
        );
        yield* expectError(
          tickets.move({ id: "LPF1-3", before: "LPF1-2" }),
          "invalid_input",
          { exit: 2 },
        );
        yield* expectError(
          tickets.create({ title: "x", column: "todo", before: "LPF1-2" }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-TKT-020 archive hides, keeps and reserves", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const query = yield* Query;
        const links = yield* Links;
        yield* tickets.update({ id: "LPF1-2", body: "b", tags_add: ["x"] });
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* claimAs("LPF1-2", "agent-a");
        const rev = (yield* tickets.get({ id: "LPF1-2" })).rev;
        yield* tickets.archive({ id: "LPF1-2" });
        expect(ids(yield* query.list({ board: "LPF1" }))).not.toContain(
          "LPF1-2",
        );
        expect(
          ids(yield* query.list({ board: "LPF1", archived: true })),
        ).toContain("LPF1-2");
        const t = yield* tickets.get({ id: "LPF1-2" });
        expect(t.body).toBe("b");
        expect([...t.tags]).toEqual(["x"]);
        expect(t.links.length).toBe(0);
        expect(t.claim?.holder).toBe("agent-a");
        expect(t.rev).toBe(rev);
        const n = yield* tickets.create({ title: "new" });
        expect(n.id).toBe("LPF1-5");
      }),
    ));

  test("TC-TKT-021 archive twice, and archive an unknown ticket", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* tickets.archive({ id: "LPF1-2" });
        const after1 = yield* snapshot();
        yield* TestClock.adjust("10 minutes");
        yield* tickets.archive({ id: "LPF1-2" });
        expect(yield* snapshot()).toEqual(after1);
        const e = yield* tickets.archive({ id: "LPF1-99" }).pipe(Effect.flip);
        expect(tag(e)).toBe("TicketNotFound");
      }),
    ));

  test("TC-TKT-026 archive keeps the claim and the revision", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        yield* claimAs("LPF1-2", "agent-a");
        yield* tickets.update({ id: "LPF1-2", title: "one" });
        yield* tickets.update({ id: "LPF1-2", title: "two" });
        const log = yield* snapshot(["claim_log"]);
        yield* tickets.archive({ id: "LPF1-2" });
        const claim = yield* rows<{ holder: string }>(
          "SELECT holder FROM claims WHERE ticket_id = 'LPF1-2'",
        );
        expect(claim[0]?.holder).toBe("agent-a");
        const t = yield* rows<{ rev: number; archived: number }>(
          "SELECT rev, archived FROM tickets WHERE id = 'LPF1-2'",
        );
        expect(t[0]).toEqual({ rev: 3, archived: 1 });
        expect(yield* snapshot(["claim_log"])).toEqual(log);
      }),
    ));

  test("TC-TKT-022 empty board lists nothing", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const query = yield* Query;
        const r = yield* query.list({ board: "LPF1" });
        expect(r.tickets).toEqual([]);
        expect((r as { next_cursor?: string }).next_cursor).toBeUndefined();
      }),
    ));

  test("TC-TKT-023 large description round-trips", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const body = "x".repeat(64 * 1024);
        const t = yield* tickets.create({ title: "big", body });
        expect((yield* tickets.get({ id: t.id })).body).toBe(body);
        const before = yield* snapshot();
        yield* expectError(
          tickets.create({ title: "too big", body: "x".repeat(1024 * 1024) }),
          "invalid_input",
          { exit: 2 },
        );
        expect(yield* snapshot()).toEqual(before);
      }),
    ));

  test("TC-TKT-024 unicode, emoji and newlines round-trip", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF1();
        const tickets = yield* Tickets;
        const title = "Ünïcode ✓ 日本語";
        const body = "line 1\n\tline 2\n\n  indented 👩‍💻\nend";
        const t = yield* tickets.create({ title, body });
        const got = yield* tickets.get({ id: t.id });
        expect(got.title).toBe(title);
        expect(got.body).toBe(body);
        expect(Buffer.byteLength(got.body)).toBe(Buffer.byteLength(body));
      }),
    ));

  test("TC-TKT-025 updated changes only when the ticket's own content changes", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const tickets = yield* Tickets;
        const links = yield* Links;
        const updated = () =>
          rows<{ updated: string }>(
            "SELECT updated FROM tickets WHERE id = 'LPF1-1'",
          ).pipe(Effect.map((r) => r[0]?.updated));
        const start = yield* updated();
        yield* TestClock.adjust("1 minute");
        yield* tickets.update({ id: "LPF1-1", title: "t" });
        const afterTitle = yield* updated();
        expect(afterTitle).not.toBe(start);
        yield* TestClock.adjust("1 minute");
        yield* tickets.move({ id: "LPF1-1", column: "review" }); // OQ-15
        yield* links.link({ from: "LPF1-1", type: "blocks", to: "LPF1-2" });
        yield* claimAs("LPF1-1", "agent-a");
        yield* tickets.archive({ id: "LPF1-1" });
        expect(yield* updated()).toBe(afterTitle);
      }),
    ));
});
