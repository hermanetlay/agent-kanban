import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { Effect, Ref, Stream } from "effect";
import { TestClock } from "effect/testing";
import { Changes } from "../../src/core/index.ts";
import {
  pollCounter,
  rawSql,
  seedF2,
  storeFile,
  withCore,
} from "../support/index.ts";

const dataVersion = (db: Database) =>
  (db.query("PRAGMA data_version").get() as { data_version: number })
    .data_version;

describe("changes", () => {
  test("TC-CHG-002 data_version moves for another connection's commit, not for its own", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const file = yield* storeFile();
        const x = new Database(file);
        const y = new Database(file);
        const v0 = dataVersion(x);
        x.run("UPDATE tickets SET title = 'x' WHERE id = 'LPF1-1'");
        expect(dataVersion(x)).toBe(v0);
        y.run("UPDATE tickets SET title = 'y' WHERE id = 'LPF1-1'");
        expect(dataVersion(x)).not.toBe(v0);
        x.close();
        y.close();
      }),
    ));

  test("TC-CHG-005 quiet database, no signals", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const changes = yield* Changes;
        const seen = yield* Ref.make(0);
        const polls = yield* pollCounter();
        yield* Effect.forkScoped(
          changes.stream.pipe(
            Stream.runForEach(() => Ref.update(seen, (n) => n + 1)),
          ),
        );
        yield* TestClock.adjust("10 seconds");
        expect(yield* Ref.get(seen)).toBe(0);
        // 40 interval polls in 10 s, plus an optional immediate poll at t=0.
        expect([40, 41]).toContain(yield* polls.count());
      }).pipe(Effect.scoped),
    ));

  test("TC-CHG-006 the poll stops when the TUI closes", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const changes = yield* Changes;
        const polls = yield* pollCounter();
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* Effect.forkScoped(Stream.runDrain(changes.stream));
            yield* TestClock.adjust("1 second");
          }),
        );
        const after = yield* polls.count();
        yield* TestClock.adjust("5 seconds");
        expect(yield* polls.count()).toBe(after);
        expect(yield* polls.connectionClosed()).toBe(true);
      }),
    ));

  test("TC-CHG-007 the poll uses its own connection", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const polls = yield* pollCounter();
        const file = yield* storeFile();
        const holder = new Database(file);
        holder.run("BEGIN IMMEDIATE");
        holder.run("UPDATE tickets SET title = 'held' WHERE id = 'LPF1-1'");
        const changes = yield* Changes;
        try {
          yield* Effect.forkScoped(Stream.runDrain(changes.stream));
          const before = yield* polls.count();
          yield* TestClock.adjust("1 second");
          expect((yield* polls.count()) - before).toBe(4);
          expect(yield* polls.errors()).toEqual([]);
        } finally {
          holder.run("ROLLBACK");
          holder.close();
        }
        // The poll never holds the writer lock because the Changes connection is
        // opened read-only (RFC-0003 §4): a write on it fails, and a second
        // connection can still take BEGIN IMMEDIATE right after a poll tick.
        const err = (yield* Effect.flip(
          changes.sql("CREATE TABLE changes_ro_probe (x integer)"),
        )) as { cause?: unknown };
        // SQLITE_READONLY: "attempt to write a readonly database".
        expect(String(err.cause ?? err)).toMatch(/readonly/i);
        const writer = new Database(file);
        yield* TestClock.adjust("1 second");
        expect(() => {
          writer.run("BEGIN IMMEDIATE");
          writer.run("COMMIT");
        }).not.toThrow();
        writer.close();
      }).pipe(Effect.scoped),
    ));
});
