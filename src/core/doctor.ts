import { Context, Effect, Layer } from "effect";
import { SqlClient, type SqlError } from "effect/sql";
import { Db, isSqliteCorruptError } from "./db.ts";
import type { DbBusy, DbCorrupt } from "./errors.ts";
import { Faults } from "./faults.ts";
import { evenRerank } from "./ranks.ts";

export interface DoctorFinding {
  readonly check: string;
  readonly board_id?: string | null;
  readonly fixed: boolean;
  readonly [key: string]: unknown;
}

export interface DoctorResult {
  readonly findings: DoctorFinding[];
}

export interface DoctorShape {
  run: (input: {
    readonly fix?: boolean;
  }) => Effect.Effect<DoctorResult, DbBusy | DbCorrupt, never>;
}

interface MutableFinding {
  check: string;
  board_id?: string | null;
  fixed: boolean;
  [key: string]: unknown;
}

interface PendingFix {
  readonly finding: MutableFinding;
  readonly repair: () => Effect.Effect<void, SqlError.SqlError>;
}

/** Store doctor/repair (RFC-0003 §2, FR30). */
export class Doctor extends Context.Service<Doctor, DoctorShape>()(
  "kb/Doctor",
) {}

const MAX_RANK_LENGTH = 32;

/** The board ID from a ticket ID (`LPF1-2` -> `LPF1`). */
const boardIdFromTicket = (ticketId: string | null): string | null => {
  if (ticketId === null) return null;
  const at = ticketId.lastIndexOf("-");
  return at > 0 ? ticketId.slice(0, at) : null;
};

const boardOfFkRow = (
  sql: SqlClient.SqlClient,
  table: string,
  rowid: number,
): Effect.Effect<string | null, SqlError.SqlError> =>
  Effect.gen(function* () {
    switch (table) {
      case "boards": {
        const rows = yield* sql.unsafe<{ board_id: string }>(
          "select id as board_id from boards where rowid = ?",
          [rowid],
        );
        return rows[0]?.board_id ?? null;
      }
      case "columns":
      case "reltypes":
      case "tags":
      case "tickets": {
        const rows = yield* sql.unsafe<{ board_id: string }>(
          `select board_id from ${table} where rowid = ?`,
          [rowid],
        );
        return rows[0]?.board_id ?? null;
      }
      case "ticket_bodies": {
        const rows = yield* sql.unsafe<{ ticket_id: string }>(
          "select ticket_id from ticket_bodies where rowid = ?",
          [rowid],
        );
        return boardIdFromTicket(rows[0]?.ticket_id ?? null);
      }
      case "claims": {
        const rows = yield* sql.unsafe<{ ticket_id: string }>(
          "select ticket_id from claims where rowid = ?",
          [rowid],
        );
        return boardIdFromTicket(rows[0]?.ticket_id ?? null);
      }
      case "links": {
        const rows = yield* sql.unsafe<{ from_id: string }>(
          "select from_id from links where rowid = ?",
          [rowid],
        );
        return boardIdFromTicket(rows[0]?.from_id ?? null);
      }
      default:
        return null;
    }
  });

const run = (input: { readonly fix?: boolean }) =>
  Effect.gen(function* () {
    const fix = input?.fix === true;
    const db = yield* Db;
    const faults = yield* Faults;
    // First prove the store is readable (and the schema version is right)
    // before the integrity check touches the file.
    yield* db.read(Effect.void);

    // 1. SQLite integrity. A broken store is reported, never written to. The
    // pragma can itself raise SQLITE_CORRUPT on a damaged page; that is a
    // finding, not a db_corrupt failure (TC-DOC-002). A file that is not a
    // database at all already failed the version check above (TC-DOC-013).
    const client = yield* SqlClient.SqlClient;
    const integrity = yield* client
      .unsafe<{ integrity_check: string }>("PRAGMA integrity_check")
      .pipe(
        Effect.map(
          (rows) =>
            rows.length > 0 &&
            rows.every((row) => Object.values(row)[0] === "ok"),
        ),
        Effect.catch((error) =>
          isSqliteCorruptError(error)
            ? Effect.succeed(false)
            : Effect.die(error),
        ),
      );
    if (!integrity) {
      return {
        findings: [
          {
            check: "integrity_check",
            board_id: null,
            fixed: false,
            hint: "Restore the store from a backup.",
          },
        ],
      };
    }

    const body = Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const findings: MutableFinding[] = [];
      const fixes: PendingFix[] = [];

      // 2. Foreign keys: report, never fix.
      const fkRows = yield* sql.unsafe<{
        table: string;
        rowid: number;
        parent: string;
        fkid: number;
      }>("PRAGMA foreign_key_check");
      for (const row of fkRows) {
        const boardId = yield* boardOfFkRow(sql, row.table, row.rowid);
        findings.push({
          check: "foreign_key_check",
          board_id: boardId,
          fixed: false,
          table: row.table,
          rowid: row.rowid,
          parent: row.parent,
        });
      }

      // 3. Tickets with no body row.
      const missingBodies = yield* sql.unsafe<{
        id: string;
        board_id: string;
      }>(
        `select t.id, t.board_id
         from tickets t
         left join ticket_bodies b on b.ticket_id = t.id
         where b.ticket_id is null
         order by t.board_id, t.number`,
      );
      for (const row of missingBodies) {
        const finding: MutableFinding = {
          check: "missing_body",
          board_id: row.board_id,
          ticket_id: row.id,
          fixed: false,
        };
        findings.push(finding);
        fixes.push({
          finding,
          repair: () =>
            sql
              .unsafe(
                "insert or ignore into ticket_bodies (ticket_id, body) values (?, '')",
                [row.id],
              )
              .pipe(Effect.asVoid),
        });
      }

      // 4. next_number behind the highest ticket number on the board.
      const nextNumbers = yield* sql.unsafe<{
        id: string;
        next_number: number;
        max_number: number;
      }>(
        `select b.id, b.next_number, coalesce(max(t.number), 0) as max_number
         from boards b
         left join tickets t on t.board_id = b.id
         group by b.id
         having b.next_number < coalesce(max(t.number), 0)
         order by b.id`,
      );
      for (const row of nextNumbers) {
        const finding: MutableFinding = {
          check: "next_number",
          board_id: row.id,
          fixed: false,
          current: row.next_number,
          expected: row.max_number,
        };
        findings.push(finding);
        fixes.push({
          finding,
          repair: () =>
            sql
              .unsafe("update boards set next_number = ? where id = ?", [
                row.max_number,
                row.id,
              ])
              .pipe(Effect.asVoid),
        });
      }

      // 5. Board ID counters missing or below the highest board number.
      const boards = yield* sql.unsafe<{ id: string }>(
        "select id from boards order by id",
      );
      const prefixes = new Map<string, { highest: number; boardId: string }>();
      for (const board of boards) {
        const match = /^(.*?)(\d+)$/.exec(board.id);
        if (match === null) continue;
        const prefix = match[1] as string;
        const number = Number(match[2]);
        const current = prefixes.get(prefix);
        if (current === undefined || number > current.highest) {
          prefixes.set(prefix, { highest: number, boardId: board.id });
        }
      }
      const counters = yield* sql.unsafe<{
        prefix: string;
        last_number: number;
      }>("select prefix, last_number from board_id_counters");
      const counterByPrefix = new Map(
        counters.map((c) => [c.prefix, c.last_number]),
      );
      for (const [prefix, info] of [...prefixes.entries()].sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      )) {
        const last = counterByPrefix.get(prefix);
        if (last !== undefined && last >= info.highest) continue;
        const finding: MutableFinding = {
          check: "board_id_counter",
          board_id: info.boardId,
          prefix,
          fixed: false,
          expected: info.highest,
        };
        findings.push(finding);
        fixes.push({
          finding,
          repair: () =>
            (last === undefined
              ? sql.unsafe(
                  "insert into board_id_counters (prefix, last_number) values (?, ?)",
                  [prefix, info.highest],
                )
              : sql.unsafe(
                  "update board_id_counters set last_number = ? where prefix = ? and last_number < ?",
                  [info.highest, prefix, info.highest],
                )
            ).pipe(Effect.asVoid),
        });
      }

      // 6. Ranks longer than 32 characters: re-rank the column evenly.
      const longColumns = yield* sql.unsafe<{
        board_id: string;
        column_id: string;
      }>(
        `select board_id, column_id
         from tickets
         where length(rank) > ? and archived = 0
         group by board_id, column_id
         order by board_id, column_id`,
        [MAX_RANK_LENGTH],
      );
      for (const row of longColumns) {
        const finding: MutableFinding = {
          check: "long_rank",
          board_id: row.board_id,
          column_id: row.column_id,
          fixed: false,
        };
        findings.push(finding);
        fixes.push({
          finding,
          repair: () =>
            Effect.gen(function* () {
              const rows = yield* sql.unsafe<{ id: string; rank: string }>(
                `select id, rank from tickets
                 where board_id = ? and column_id = ? and archived = 0
                 order by rank, id`,
                [row.board_id, row.column_id],
              );
              const ranks = evenRerank(rows.map((r) => r.rank));
              for (let i = 0; i < rows.length; i++) {
                const ticket = rows[i];
                const rank = ranks[i];
                if (ticket === undefined || rank === undefined) continue;
                yield* sql.unsafe("update tickets set rank = ? where id = ?", [
                  rank,
                  ticket.id,
                ]);
              }
            }),
        });
      }

      if (!fix) return { findings };

      let repaired = 0;
      for (const pending of fixes) {
        yield* pending.repair();
        pending.finding.fixed = true;
        repaired++;
        if (repaired === 1) {
          yield* faults.check("doctor.fix.after-first-repair");
        }
      }
      return { findings };
    });

    return yield* fix ? db.write(body) : db.read(body);
    // R = never cast: Db, Faults and SqlClient are resolved from the caller's context at call time.
  }) as unknown as ReturnType<DoctorShape["run"]>;

export const DoctorLive: Layer.Layer<Doctor> = Layer.succeed(Doctor, {
  run,
});
