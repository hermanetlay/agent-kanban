import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import type { SqlClient } from "effect/sql";
import { effect } from "reylo/effect";
import { migrate } from "../../src/core/migrations.ts";
import { SqliteLive } from "../../src/core/sqlite.ts";
import {
  createBoard,
  createTicket,
  insertDefaultColumns,
  insertReltype,
  insertTicketBody,
  nextTicketNumber,
} from "../../src/queries/generated.ts";

export const NOW = "2026-12-18T10:00:00Z";

export const tmpDbFile = (): string =>
  join(mkdtempSync(join(tmpdir(), "kb-test-")), "kb.sqlite");

/** Runs an effect against a fresh, migrated store in a temp directory. */
export const withStore = <A, E>(
  body: (file: string) => Effect.Effect<A, E, SqlClient.SqlClient>,
  file = tmpDbFile(),
): Promise<A> =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* migrate;
      return yield* body(file);
    }).pipe(Effect.provide(SqliteLive(file))) as Effect.Effect<A, never>,
  );

/** A board with the stock columns and the usual relationship types. */
export const seedBoard = (id = "LPF1") =>
  Effect.gen(function* () {
    yield* effect(createBoard, { id, name: `Board ${id}`, created: NOW });
    yield* effect(insertDefaultColumns, { board_id: id });
    yield* effect(insertReltype, {
      board_id: id,
      id: "depends-on",
      name: "depends on",
      inverse: "blocks",
      blocking: 1,
    });
    yield* effect(insertReltype, {
      board_id: id,
      id: "relates-to",
      name: "relates to",
      inverse: "relates-to",
      blocking: 0,
    });
  });

/** A ticket with a body, numbered from the board's counter. */
export const addTicket = (
  board: string,
  title: string,
  opts: { column?: string; rank?: string; body?: string } = {},
) =>
  Effect.gen(function* () {
    const n = yield* effect(nextTicketNumber, { id: board });
    const number = n?.next_number ?? 0;
    const id = `${board}-${number}`;
    yield* effect(createTicket, {
      id,
      board_id: board,
      number,
      title,
      column_id: opts.column ?? "todo",
      rank: opts.rank ?? String.fromCharCode(96 + number),
      now: NOW,
    });
    yield* effect(insertTicketBody, { ticket_id: id, body: opts.body ?? "" });
    return id;
  });
