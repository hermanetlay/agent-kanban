// Written by `reylo generate typescript` from src/queries/**/*.sql: edit the queries and run it again, never this file.
import * as reylo from "reylo/module";
import type { Query, QueryColumns } from "reylo";

/**
 * ```sql
 * insert into links (from_id, type, to_id) values (:from_id::text, :type::text, :to_id::text)
 * on conflict do nothing
 * returning from_id, type, to_id
 * ```
 */
export const addLink = reylo.defineSqliteQuery({
  sql: "insert into links (from_id, type, to_id) values (:from_id::text, :type::text, :to_id::text)\non conflict do nothing\nreturning from_id, type, to_id\n",
  params: ["from_id","type","to_id"],
  cardinality: "maybeOne",
  text: "insert into links (from_id, type, to_id) values (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT))\non conflict do nothing\nreturning from_id, type, to_id",
  order: ["from_id","type","to_id"],
  marks: [[54,55],[71,72],[88,89]],
  inputs: {"from_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"type":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"to_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["from_id","text"],["type","text"],["to_id","text"]],
  row: (v) => ({ "from_id": v[0], "type": v[1], "to_id": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/links/add_link.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ from_id: string; type: string; to_id: string }, { from_id: string; type: string; to_id: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["rowid"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"]; table: "links" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "links" };
}>> & QueryColumns<addLink.Row> & {
  readonly source: string;
  readonly "~standard": addLink.StandardQuery;
};
export declare namespace addLink {
  type Params = { from_id: string; type: string; to_id: string };
  type Row = { from_id: string; type: string; to_id: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["rowid"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"]; table: "links" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "links" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "from_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "type"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "to_id"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * insert into tags (board_id, ticket_id, tag) values (:board_id::text, :ticket_id::text, :tag::text)
 * on conflict do nothing
 * ```
 */
export const addTag = reylo.defineSqliteQuery({
  sql: "insert into tags (board_id, ticket_id, tag) values (:board_id::text, :ticket_id::text, :tag::text)\non conflict do nothing\n",
  params: ["board_id","ticket_id","tag"],
  cardinality: "none",
  text: "insert into tags (board_id, ticket_id, tag) values (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT))\non conflict do nothing",
  order: ["board_id","ticket_id","tag"],
  marks: [[57,58],[74,75],[91,92]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"tag":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tags/add_tag.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; ticket_id: string; tag: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "tags" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id", "tag"]; table: "tags" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tags" };
}>> & QueryColumns<addTag.Row> & {
  readonly source: string;
  readonly "~standard": addTag.StandardQuery;
};
export declare namespace addTag {
  type Params = { board_id: string; ticket_id: string; tag: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "tags" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id", "tag"]; table: "tags" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tags" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * insert into claim_log (ticket_id, action, holder, performed_by, at)
 * values (:ticket_id::text, :action::text, :holder::text, :performed_by::text, :at::text)
 * returning id
 * ```
 */
export const appendClaimLog = reylo.defineSqliteQuery({
  sql: "insert into claim_log (ticket_id, action, holder, performed_by, at)\nvalues (:ticket_id::text, :action::text, :holder::text, :performed_by::text, :at::text)\nreturning id\n",
  params: ["ticket_id","action","holder","performed_by","at"],
  cardinality: "one",
  text: "insert into claim_log (ticket_id, action, holder, performed_by, at)\nvalues (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT))\nreturning id",
  order: ["ticket_id","action","holder","performed_by","at"],
  marks: [[81,82],[98,99],[115,116],[132,133],[149,150]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"action":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"holder":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"performed_by":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"at":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","int"]],
  row: (v) => ({ "id": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claim_log/append_claim_log.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string; action: string; holder: string; performed_by: string; at: string }, { id: number }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claim_log" };
}>> & QueryColumns<appendClaimLog.Row> & {
  readonly source: string;
  readonly "~standard": appendClaimLog.StandardQuery;
};
export declare namespace appendClaimLog {
  type Params = { ticket_id: string; action: string; holder: string; performed_by: string; at: string };
  type Row = { id: number };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claim_log" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * Board IDs that already use these initials, for example LPF1 and LPF2. The core picks the
 * lowest free number (FR3a).
 *
 * ```sql
 * select id from boards where id glob :prefix::text || '[0-9]*'
 * ```
 */
export const boardIdPrefix = reylo.defineSqliteQuery({
  sql: "-- Board IDs that already use these initials, for example LPF1 and LPF2. The core picks the\n-- lowest free number (FR3a).\nselect id from boards where id glob :prefix::text || '[0-9]*'\n",
  params: ["prefix"],
  cardinality: "many",
  readOnly: true,
  text: "-- Board IDs that already use these initials, for example LPF1 and LPF2. The core picks the\n-- lowest free number (FR3a).\nselect id from boards where id glob CAST(? AS TEXT) || '[0-9]*'",
  order: ["prefix"],
  marks: [[163,164]],
  inputs: {"prefix":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"]],
  row: (v) => ({ "id": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/boards/board_id_prefix.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ prefix: string }, { id: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<boardIdPrefix.Row> & {
  readonly source: string;
  readonly "~standard": boardIdPrefix.StandardQuery;
};
export declare namespace boardIdPrefix {
  type Params = { prefix: string };
  type Row = { id: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Increments the per-initials board ID counter and returns the new number (FR3a).
 * The row is never deleted, so board IDs are never reused.
 *
 * ```sql
 * insert into board_id_counters (prefix, last_number)
 * values (:prefix::text, 1)
 * on conflict(prefix) do update set last_number = last_number + 1
 * returning last_number
 * ```
 */
export const bumpBoardIdCounter = reylo.defineSqliteQuery({
  sql: "-- Increments the per-initials board ID counter and returns the new number (FR3a).\n-- The row is never deleted, so board IDs are never reused.\ninsert into board_id_counters (prefix, last_number)\nvalues (:prefix::text, 1)\non conflict(prefix) do update set last_number = last_number + 1\nreturning last_number\n",
  params: ["prefix"],
  cardinality: "one",
  text: "-- Increments the per-initials board ID counter and returns the new number (FR3a).\n-- The row is never deleted, so board IDs are never reused.\ninsert into board_id_counters (prefix, last_number)\nvalues (CAST(? AS TEXT), 1)\non conflict(prefix) do update set last_number = last_number + 1\nreturning last_number",
  order: ["prefix"],
  marks: [[208,209]],
  inputs: {"prefix":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["last_number","int"]],
  row: (v) => ({ "last_number": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/boards/bump_board_id_counter.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ prefix: string }, { last_number: number }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["last_number"] | readonly ["prefix"] | readonly ["rowid"]; table: "board_id_counters" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["last_number"] | readonly ["prefix"]; table: "board_id_counters" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["last_number"] | readonly ["prefix"]; table: "board_id_counters" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["prefix"]; table: "board_id_counters" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "board_id_counters" };
}>> & QueryColumns<bumpBoardIdCounter.Row> & {
  readonly source: string;
  readonly "~standard": bumpBoardIdCounter.StandardQuery;
};
export declare namespace bumpBoardIdCounter {
  type Params = { prefix: string };
  type Row = { last_number: number };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["last_number"] | readonly ["prefix"] | readonly ["rowid"]; table: "board_id_counters" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["last_number"] | readonly ["prefix"]; table: "board_id_counters" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["last_number"] | readonly ["prefix"]; table: "board_id_counters" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["prefix"]; table: "board_id_counters" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "board_id_counters" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "last_number"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * For a body or tag change that leaves the title alone. Not for moves, links, claims or archive.
 *
 * ```sql
 * update tickets set rev = rev + 1, updated = :now::text where id = :id::text
 * returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
 * ```
 */
export const bumpTicketRev = reylo.defineSqliteQuery({
  sql: "-- For a body or tag change that leaves the title alone. Not for moves, links, claims or archive.\nupdate tickets set rev = rev + 1, updated = :now::text where id = :id::text\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated\n",
  params: ["now","id"],
  cardinality: "maybeOne",
  text: "-- For a body or tag change that leaves the title alone. Not for moves, links, claims or archive.\nupdate tickets set rev = rev + 1, updated = CAST(? AS TEXT) where id = CAST(? AS TEXT)\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated",
  order: ["now","id"],
  marks: [[147,148],[174,175]],
  inputs: {"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["board_id","text"],["number","int"],["title","text"],["column_id","text"],["rank","text"],["archived","int"],["rev","int"],["created","text"],["updated","text"]],
  row: (v) => ({ "id": v[0], "board_id": v[1], "number": v[2], "title": v[3], "column_id": v[4], "rank": v[5], "archived": v[6], "rev": v[7], "created": v[8], "updated": v[9] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tickets/bump_ticket_rev.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ now: string; id: string }, { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
}>> & QueryColumns<bumpTicketRev.Row> & {
  readonly source: string;
  readonly "~standard": bumpTicketRev.StandardQuery;
};
export declare namespace bumpTicketRev {
  type Params = { now: string; id: string };
  type Row = { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "updated"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Fails on the primary key when the ticket is already claimed: the atomic claim (FR18).
 *
 * ```sql
 * insert into claims (ticket_id, holder, claimed_at) values (:ticket_id::text, :holder::text, :now::text)
 * returning ticket_id, holder, claimed_at
 * ```
 */
export const claimTicket = reylo.defineSqliteQuery({
  sql: "-- Fails on the primary key when the ticket is already claimed: the atomic claim (FR18).\ninsert into claims (ticket_id, holder, claimed_at) values (:ticket_id::text, :holder::text, :now::text)\nreturning ticket_id, holder, claimed_at\n",
  params: ["ticket_id","holder","now"],
  cardinality: "one",
  text: "-- Fails on the primary key when the ticket is already claimed: the atomic claim (FR18).\ninsert into claims (ticket_id, holder, claimed_at) values (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT))\nreturning ticket_id, holder, claimed_at",
  order: ["ticket_id","holder","now"],
  marks: [[153,154],[170,171],[187,188]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"holder":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"],["claimed_at","text"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1], "claimed_at": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claims/claim_ticket.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string; holder: string; now: string }, { ticket_id: string; holder: string; claimed_at: string }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
}>> & QueryColumns<claimTicket.Row> & {
  readonly source: string;
  readonly "~standard": claimTicket.StandardQuery;
};
export declare namespace claimTicket {
  type Params = { ticket_id: string; holder: string; now: string };
  type Row = { ticket_id: string; holder: string; claimed_at: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * For tag_in_use: claimed tickets that carry the tag, whoever holds them.
 *
 * ```sql
 * select t.ticket_id, c.holder
 * from tags t join claims c on c.ticket_id = t.ticket_id
 * where t.board_id = :board_id::text and t.tag = :tag::text
 * order by t.ticket_id
 * ```
 */
export const claimedTicketsWithTag = reylo.defineSqliteQuery({
  sql: "-- For tag_in_use: claimed tickets that carry the tag, whoever holds them.\nselect t.ticket_id, c.holder\nfrom tags t join claims c on c.ticket_id = t.ticket_id\nwhere t.board_id = :board_id::text and t.tag = :tag::text\norder by t.ticket_id\n",
  params: ["board_id","tag"],
  cardinality: "many",
  readOnly: true,
  text: "-- For tag_in_use: claimed tickets that carry the tag, whoever holds them.\nselect t.ticket_id, c.holder\nfrom tags t join claims c on c.ticket_id = t.ticket_id\nwhere t.board_id = CAST(? AS TEXT) and t.tag = CAST(? AS TEXT)\norder by t.ticket_id",
  order: ["board_id","tag"],
  marks: [[183,184],[211,212]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"tag":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/tags/claimed_tickets_with_tag.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; tag: string }, { ticket_id: string; holder: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<claimedTicketsWithTag.Row> & {
  readonly source: string;
  readonly "~standard": claimedTicketsWithTag.StandardQuery;
};
export declare namespace claimedTicketsWithTag {
  type Params = { board_id: string; tag: string };
  type Row = { ticket_id: string; holder: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * select count(*) as tickets from tickets where board_id = :board_id::text and column_id = :column_id::text
 * ```
 */
export const countColumnTickets = reylo.defineSqliteQuery({
  sql: "select count(*) as tickets from tickets where board_id = :board_id::text and column_id = :column_id::text\n",
  params: ["board_id","column_id"],
  cardinality: "one",
  readOnly: true,
  text: "select count(*) as tickets from tickets where board_id = CAST(? AS TEXT) and column_id = CAST(? AS TEXT)",
  order: ["board_id","column_id"],
  marks: [[62,63],[94,95]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["tickets","int"]],
  row: (v) => ({ "tickets": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/columns/count_column_tickets.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; column_id: string }, { tickets: number }, "one", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<countColumnTickets.Row> & {
  readonly source: string;
  readonly "~standard": countColumnTickets.StandardQuery;
};
export declare namespace countColumnTickets {
  type Params = { board_id: string; column_id: string };
  type Row = { tickets: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "tickets"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select count(*) as links from links l join tickets t on t.id = l.from_id
 * where t.board_id = :board_id::text and l.type = :type::text
 * ```
 */
export const countReltypeLinks = reylo.defineSqliteQuery({
  sql: "select count(*) as links from links l join tickets t on t.id = l.from_id\nwhere t.board_id = :board_id::text and l.type = :type::text\n",
  params: ["board_id","type"],
  cardinality: "one",
  readOnly: true,
  text: "select count(*) as links from links l join tickets t on t.id = l.from_id\nwhere t.board_id = CAST(? AS TEXT) and l.type = CAST(? AS TEXT)",
  order: ["board_id","type"],
  marks: [[97,98],[126,127]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"type":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["links","int"]],
  row: (v) => ({ "links": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/columns/count_reltype_links.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; type: string }, { links: number }, "one", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<countReltypeLinks.Row> & {
  readonly source: string;
  readonly "~standard": countReltypeLinks.StandardQuery;
};
export declare namespace countReltypeLinks {
  type Params = { board_id: string; type: string };
  type Row = { links: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "links"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * A new board. The ID comes from the board_id_prefix lookup (FR3a).
 *
 * ```sql
 * insert into boards (id, name, created)
 * values (:id::text, :name::text, :created::text)
 * returning id, name, created, next_number, stale_threshold_minutes
 * ```
 */
export const createBoard = reylo.defineSqliteQuery({
  sql: "-- A new board. The ID comes from the board_id_prefix lookup (FR3a).\ninsert into boards (id, name, created)\nvalues (:id::text, :name::text, :created::text)\nreturning id, name, created, next_number, stale_threshold_minutes\n",
  params: ["id","name","created"],
  cardinality: "one",
  text: "-- A new board. The ID comes from the board_id_prefix lookup (FR3a).\ninsert into boards (id, name, created)\nvalues (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT))\nreturning id, name, created, next_number, stale_threshold_minutes",
  order: ["id","name","created"],
  marks: [[121,122],[138,139],[155,156]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"created":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["name","text"],["created","text"],["next_number","int"],["stale_threshold_minutes","int"]],
  row: (v) => ({ "id": v[0], "name": v[1], "created": v[2], "next_number": v[3], "stale_threshold_minutes": v[4] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/boards/create_board.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string; name: string; created: string }, { id: string; name: string; created: string; next_number: number; stale_threshold_minutes: number }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["created"] | readonly ["id"] | readonly ["name"] | readonly ["next_number"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"]; table: "boards" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["created"] | readonly ["id"] | readonly ["name"] | readonly ["next_number"] | readonly ["stale_threshold_minutes"]; table: "boards" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created"] | readonly ["id"] | readonly ["name"] | readonly ["next_number"] | readonly ["stale_threshold_minutes"]; table: "boards" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "boards" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["name"]; table: "boards" };
}>> & QueryColumns<createBoard.Row> & {
  readonly source: string;
  readonly "~standard": createBoard.StandardQuery;
};
export declare namespace createBoard {
  type Params = { id: string; name: string; created: string };
  type Row = { id: string; name: string; created: string; next_number: number; stale_threshold_minutes: number };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["created"] | readonly ["id"] | readonly ["name"] | readonly ["next_number"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"]; table: "boards" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["created"] | readonly ["id"] | readonly ["name"] | readonly ["next_number"] | readonly ["stale_threshold_minutes"]; table: "boards" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created"] | readonly ["id"] | readonly ["name"] | readonly ["next_number"] | readonly ["stale_threshold_minutes"]; table: "boards" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "boards" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["name"]; table: "boards" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "next_number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "stale_threshold_minutes"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * insert into tickets (id, board_id, number, title, column_id, rank, created, updated)
 * values (:id::text, :board_id::text, :number::integer, :title::text, :column_id::text, :rank::text, :now::text, :now::text)
 * returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
 * ```
 */
export const createTicket = reylo.defineSqliteQuery({
  sql: "insert into tickets (id, board_id, number, title, column_id, rank, created, updated)\nvalues (:id::text, :board_id::text, :number::integer, :title::text, :column_id::text, :rank::text, :now::text, :now::text)\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated\n",
  params: ["id","board_id","number","title","column_id","rank","now"],
  cardinality: "one",
  text: "insert into tickets (id, board_id, number, title, column_id, rank, created, updated)\nvalues (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS INTEGER), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT))\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated",
  order: ["id","board_id","number","title","column_id","rank","now","now"],
  marks: [[98,99],[115,116],[132,133],[152,153],[169,170],[186,187],[203,204],[220,221]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"number":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"title":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"rank":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["board_id","text"],["number","int"],["title","text"],["column_id","text"],["rank","text"],["archived","int"],["rev","int"],["created","text"],["updated","text"]],
  row: (v) => ({ "id": v[0], "board_id": v[1], "number": v[2], "title": v[3], "column_id": v[4], "rank": v[5], "archived": v[6], "rev": v[7], "created": v[8], "updated": v[9] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tickets/create_ticket.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string; board_id: string; number: number; title: string; column_id: string; rank: string; now: string }, { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["column_id"] | readonly ["created"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["title"] | readonly ["updated"]; table: "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["column_id"] | readonly ["created"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["title"] | readonly ["updated"]; table: "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["column_id"] | readonly ["created"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["title"] | readonly ["updated"]; table: "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
}>> & QueryColumns<createTicket.Row> & {
  readonly source: string;
  readonly "~standard": createTicket.StandardQuery;
};
export declare namespace createTicket {
  type Params = { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; now: string };
  type Row = { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["column_id"] | readonly ["created"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["title"] | readonly ["updated"]; table: "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["column_id"] | readonly ["created"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["title"] | readonly ["updated"]; table: "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["column_id"] | readonly ["created"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["title"] | readonly ["updated"]; table: "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "updated"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Cascades to columns, relationship types, tickets and everything under them.
 * Run delete_board_claim_log first: the claim log has no foreign key.
 *
 * ```sql
 * delete from boards where id = :id::text
 * ```
 */
export const deleteBoard = reylo.defineSqliteQuery({
  sql: "-- Cascades to columns, relationship types, tickets and everything under them.\n-- Run delete_board_claim_log first: the claim log has no foreign key.\ndelete from boards where id = :id::text\n",
  params: ["id"],
  cardinality: "none",
  text: "-- Cascades to columns, relationship types, tickets and everything under them.\n-- Run delete_board_claim_log first: the claim log has no foreign key.\ndelete from boards where id = CAST(? AS TEXT)",
  order: ["id"],
  marks: [[185,186]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/boards/delete_board.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
}>> & QueryColumns<deleteBoard.Row> & {
  readonly source: string;
  readonly "~standard": deleteBoard.StandardQuery;
};
export declare namespace deleteBoard {
  type Params = { id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * delete from claim_log where ticket_id in (select id from tickets where board_id = :board_id::text)
 * ```
 */
export const deleteBoardClaimLog = reylo.defineSqliteQuery({
  sql: "delete from claim_log where ticket_id in (select id from tickets where board_id = :board_id::text)\n",
  params: ["board_id"],
  cardinality: "none",
  text: "delete from claim_log where ticket_id in (select id from tickets where board_id = CAST(? AS TEXT))",
  order: ["board_id"],
  marks: [[87,88]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claim_log/delete_board_claim_log.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claim_log" };
}>> & QueryColumns<deleteBoardClaimLog.Row> & {
  readonly source: string;
  readonly "~standard": deleteBoardClaimLog.StandardQuery;
};
export declare namespace deleteBoardClaimLog {
  type Params = { board_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claim_log" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * Force-release and auto-release: deletes the claim whoever holds it (FR21, FR23, FR5c).
 *
 * ```sql
 * delete from claims where ticket_id = :ticket_id::text
 * returning ticket_id, holder, claimed_at
 * ```
 */
export const deleteClaim = reylo.defineSqliteQuery({
  sql: "-- Force-release and auto-release: deletes the claim whoever holds it (FR21, FR23, FR5c).\ndelete from claims where ticket_id = :ticket_id::text\nreturning ticket_id, holder, claimed_at\n",
  params: ["ticket_id"],
  cardinality: "maybeOne",
  text: "-- Force-release and auto-release: deletes the claim whoever holds it (FR21, FR23, FR5c).\ndelete from claims where ticket_id = CAST(? AS TEXT)\nreturning ticket_id, holder, claimed_at",
  order: ["ticket_id"],
  marks: [[132,133]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"],["claimed_at","text"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1], "claimed_at": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claims/delete_claim.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string }, { ticket_id: string; holder: string; claimed_at: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
}>> & QueryColumns<deleteClaim.Row> & {
  readonly source: string;
  readonly "~standard": deleteClaim.StandardQuery;
};
export declare namespace deleteClaim {
  type Params = { ticket_id: string };
  type Row = { ticket_id: string; holder: string; claimed_at: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Deletes the tag from every ticket on a board.
 *
 * ```sql
 * delete from tags
 * where board_id = :board_id::text and tag = :tag::text
 * ```
 */
export const deleteTag = reylo.defineSqliteQuery({
  sql: "-- Deletes the tag from every ticket on a board.\ndelete from tags\nwhere board_id = :board_id::text and tag = :tag::text\n",
  params: ["board_id","tag"],
  cardinality: "none",
  text: "-- Deletes the tag from every ticket on a board.\ndelete from tags\nwhere board_id = CAST(? AS TEXT) and tag = CAST(? AS TEXT)",
  order: ["board_id","tag"],
  marks: [[88,89],[114,115]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"tag":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tags/delete_tag.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; tag: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "tags" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id", "tag"]; table: "tags" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tags" };
}>> & QueryColumns<deleteTag.Row> & {
  readonly source: string;
  readonly "~standard": deleteTag.StandardQuery;
};
export declare namespace deleteTag {
  type Params = { board_id: string; tag: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "tags" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id", "tag"]; table: "tags" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tags" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * delete from claim_log where ticket_id = :ticket_id::text
 * ```
 */
export const deleteTicketClaimLog = reylo.defineSqliteQuery({
  sql: "delete from claim_log where ticket_id = :ticket_id::text\n",
  params: ["ticket_id"],
  cardinality: "none",
  text: "delete from claim_log where ticket_id = CAST(? AS TEXT)",
  order: ["ticket_id"],
  marks: [[45,46]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claim_log/delete_ticket_claim_log.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "claim_log" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claim_log" };
}>> & QueryColumns<deleteTicketClaimLog.Row> & {
  readonly source: string;
  readonly "~standard": deleteTicketClaimLog.StandardQuery;
};
export declare namespace deleteTicketClaimLog {
  type Params = { ticket_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["action"] | readonly ["at"] | readonly ["holder"] | readonly ["id"] | readonly ["performed_by"] | readonly ["ticket_id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "claim_log" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claim_log" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * Archiving a ticket removes every link at either end (decided 2026-12-20).
 *
 * ```sql
 * delete from links where from_id = :ticket_id::text or to_id = :ticket_id::text
 * ```
 */
export const deleteTicketLinks = reylo.defineSqliteQuery({
  sql: "-- Archiving a ticket removes every link at either end (decided 2026-12-20).\ndelete from links where from_id = :ticket_id::text or to_id = :ticket_id::text\n",
  params: ["ticket_id"],
  cardinality: "none",
  text: "-- Archiving a ticket removes every link at either end (decided 2026-12-20).\ndelete from links where from_id = CAST(? AS TEXT) or to_id = CAST(? AS TEXT)",
  order: ["ticket_id","ticket_id"],
  marks: [[116,117],[143,144]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/links/delete_ticket_links.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["rowid"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"]; table: "links" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "links" };
}>> & QueryColumns<deleteTicketLinks.Row> & {
  readonly source: string;
  readonly "~standard": deleteTicketLinks.StandardQuery;
};
export declare namespace deleteTicketLinks {
  type Params = { ticket_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["rowid"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"]; table: "links" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "links" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * A symmetric link is a duplicate if it exists in either direction.
 *
 * ```sql
 * select from_id, type, to_id from links where type = :type::text and from_id = :a::text and to_id = :b::text
 * union all
 * select from_id, type, to_id from links where type = :type::text and from_id = :b::text and to_id = :a::text
 * ```
 */
export const findLinkEitherDirection = reylo.defineSqliteQuery({
  sql: "-- A symmetric link is a duplicate if it exists in either direction.\nselect from_id, type, to_id from links where type = :type::text and from_id = :a::text and to_id = :b::text\nunion all\nselect from_id, type, to_id from links where type = :type::text and from_id = :b::text and to_id = :a::text\n",
  params: ["type","a","b"],
  cardinality: "many",
  readOnly: true,
  text: "-- A symmetric link is a duplicate if it exists in either direction.\nselect from_id, type, to_id from links where type = CAST(? AS TEXT) and from_id = CAST(? AS TEXT) and to_id = CAST(? AS TEXT)\nunion all\nselect from_id, type, to_id from links where type = CAST(? AS TEXT) and from_id = CAST(? AS TEXT) and to_id = CAST(? AS TEXT)",
  order: ["type","a","b","type","b","a"],
  marks: [[126,127],[156,157],[184,185],[262,263],[292,293],[320,321]],
  inputs: {"type":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"a":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"b":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["from_id","text"],["type","text"],["to_id","text"]],
  row: (v) => ({ "from_id": v[0], "type": v[1], "to_id": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/links/find_link_either_direction.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ type: string; a: string; b: string }, { from_id: string; type: string; to_id: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<findLinkEitherDirection.Row> & {
  readonly source: string;
  readonly "~standard": findLinkEitherDirection.StandardQuery;
};
export declare namespace findLinkEitherDirection {
  type Params = { type: string; a: string; b: string };
  type Row = { from_id: string; type: string; to_id: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "from_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "type"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "to_id"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * select id, name, created, next_number, stale_threshold_minutes from boards where id = :id::text
 * ```
 */
export const getBoard = reylo.defineSqliteQuery({
  sql: "select id, name, created, next_number, stale_threshold_minutes from boards where id = :id::text\n",
  params: ["id"],
  cardinality: "maybeOne",
  readOnly: true,
  text: "select id, name, created, next_number, stale_threshold_minutes from boards where id = CAST(? AS TEXT)",
  order: ["id"],
  marks: [[91,92]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["name","text"],["created","text"],["next_number","int"],["stale_threshold_minutes","int"]],
  row: (v) => ({ "id": v[0], "name": v[1], "created": v[2], "next_number": v[3], "stale_threshold_minutes": v[4] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/boards/get_board.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string }, { id: string; name: string; created: string; next_number: number; stale_threshold_minutes: number }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<getBoard.Row> & {
  readonly source: string;
  readonly "~standard": getBoard.StandardQuery;
};
export declare namespace getBoard {
  type Params = { id: string };
  type Row = { id: string; name: string; created: string; next_number: number; stale_threshold_minutes: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "next_number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "stale_threshold_minutes"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select id, name, created, next_number, stale_threshold_minutes from boards where name = :name::text
 * ```
 */
export const getBoardByName = reylo.defineSqliteQuery({
  sql: "select id, name, created, next_number, stale_threshold_minutes from boards where name = :name::text\n",
  params: ["name"],
  cardinality: "maybeOne",
  readOnly: true,
  text: "select id, name, created, next_number, stale_threshold_minutes from boards where name = CAST(? AS TEXT)",
  order: ["name"],
  marks: [[93,94]],
  inputs: {"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["name","text"],["created","text"],["next_number","int"],["stale_threshold_minutes","int"]],
  row: (v) => ({ "id": v[0], "name": v[1], "created": v[2], "next_number": v[3], "stale_threshold_minutes": v[4] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/boards/get_board_by_name.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ name: string }, { id: string; name: string; created: string; next_number: number; stale_threshold_minutes: number }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<getBoardByName.Row> & {
  readonly source: string;
  readonly "~standard": getBoardByName.StandardQuery;
};
export declare namespace getBoardByName {
  type Params = { name: string };
  type Row = { id: string; name: string; created: string; next_number: number; stale_threshold_minutes: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "next_number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "stale_threshold_minutes"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select c.ticket_id, c.holder, c.claimed_at,
 *        coalesce(unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale
 * from claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id
 * where c.ticket_id = :ticket_id::text
 * ```
 */
export const getClaim = reylo.defineSqliteQuery({
  sql: "select c.ticket_id, c.holder, c.claimed_at,\n       coalesce(unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale\nfrom claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id\nwhere c.ticket_id = :ticket_id::text\n",
  params: ["now","ticket_id"],
  cardinality: "maybeOne",
  readOnly: true,
  text: "select c.ticket_id, c.holder, c.claimed_at,\n       coalesce(unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(CAST(? AS TEXT)), 0) as stale\nfrom claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id\nwhere c.ticket_id = CAST(? AS TEXT)",
  order: ["now","ticket_id"],
  marks: [[134,135],[270,271]],
  inputs: {"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"],["claimed_at","text"],["stale","int"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1], "claimed_at": v[2], "stale": v[3] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/claims/get_claim.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ now: string; ticket_id: string }, { ticket_id: string; holder: string; claimed_at: string; stale: number }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<getClaim.Row> & {
  readonly source: string;
  readonly "~standard": getClaim.StandardQuery;
};
export declare namespace getClaim {
  type Params = { now: string; ticket_id: string };
  type Row = { ticket_id: string; holder: string; claimed_at: string; stale: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "stale"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select board_id, id, name, position, auto_release from columns where board_id = :board_id::text and id = :id::text
 * ```
 */
export const getColumn = reylo.defineSqliteQuery({
  sql: "select board_id, id, name, position, auto_release from columns where board_id = :board_id::text and id = :id::text\n",
  params: ["board_id","id"],
  cardinality: "maybeOne",
  readOnly: true,
  text: "select board_id, id, name, position, auto_release from columns where board_id = CAST(? AS TEXT) and id = CAST(? AS TEXT)",
  order: ["board_id","id"],
  marks: [[85,86],[110,111]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["board_id","text"],["id","text"],["name","text"],["position","int"],["auto_release","int"]],
  row: (v) => ({ "board_id": v[0], "id": v[1], "name": v[2], "position": v[3], "auto_release": v[4] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/columns/get_column.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; id: string }, { board_id: string; id: string; name: string; position: number; auto_release: number }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<getColumn.Row> & {
  readonly source: string;
  readonly "~standard": getColumn.StandardQuery;
};
export declare namespace getColumn {
  type Params = { board_id: string; id: string };
  type Row = { board_id: string; id: string; name: string; position: number; auto_release: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "position"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "auto_release"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select id, board_id, number, title, column_id, rank, archived, rev, created, updated from tickets where id = :id::text
 * ```
 */
export const getTicket = reylo.defineSqliteQuery({
  sql: "select id, board_id, number, title, column_id, rank, archived, rev, created, updated from tickets where id = :id::text\n",
  params: ["id"],
  cardinality: "maybeOne",
  readOnly: true,
  text: "select id, board_id, number, title, column_id, rank, archived, rev, created, updated from tickets where id = CAST(? AS TEXT)",
  order: ["id"],
  marks: [[114,115]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["board_id","text"],["number","int"],["title","text"],["column_id","text"],["rank","text"],["archived","int"],["rev","int"],["created","text"],["updated","text"]],
  row: (v) => ({ "id": v[0], "board_id": v[1], "number": v[2], "title": v[3], "column_id": v[4], "rank": v[5], "archived": v[6], "rev": v[7], "created": v[8], "updated": v[9] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/tickets/get_ticket.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string }, { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<getTicket.Row> & {
  readonly source: string;
  readonly "~standard": getTicket.StandardQuery;
};
export declare namespace getTicket {
  type Params = { id: string };
  type Row = { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "updated"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * select ticket_id, body from ticket_bodies where ticket_id = :ticket_id::text
 * ```
 */
export const getTicketBody = reylo.defineSqliteQuery({
  sql: "select ticket_id, body from ticket_bodies where ticket_id = :ticket_id::text\n",
  params: ["ticket_id"],
  cardinality: "maybeOne",
  readOnly: true,
  text: "select ticket_id, body from ticket_bodies where ticket_id = CAST(? AS TEXT)",
  order: ["ticket_id"],
  marks: [[65,66]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["body","text"]],
  row: (v) => ({ "ticket_id": v[0], "body": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/bodies/get_ticket_body.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string }, { ticket_id: string; body: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<getTicketBody.Row> & {
  readonly source: string;
  readonly "~standard": getTicketBody.StandardQuery;
};
export declare namespace getTicketBody {
  type Params = { ticket_id: string };
  type Row = { ticket_id: string; body: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "body"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * insert into columns (board_id, id, name, position, auto_release)
 * values (:board_id::text, :id::text, :name::text, :position::integer, :auto_release::integer)
 * returning board_id, id, name, position, auto_release
 * ```
 */
export const insertColumn = reylo.defineSqliteQuery({
  sql: "insert into columns (board_id, id, name, position, auto_release)\nvalues (:board_id::text, :id::text, :name::text, :position::integer, :auto_release::integer)\nreturning board_id, id, name, position, auto_release\n",
  params: ["board_id","id","name","position","auto_release"],
  cardinality: "one",
  text: "insert into columns (board_id, id, name, position, auto_release)\nvalues (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS INTEGER), CAST(? AS INTEGER))\nreturning board_id, id, name, position, auto_release",
  order: ["board_id","id","name","position","auto_release"],
  marks: [[78,79],[95,96],[112,113],[129,130],[149,150]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"position":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"auto_release":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false}},
  columns: [["board_id","text"],["id","text"],["name","text"],["position","int"],["auto_release","int"]],
  row: (v) => ({ "board_id": v[0], "id": v[1], "name": v[2], "position": v[3], "auto_release": v[4] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/insert_column.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; id: string; name: string; position: number; auto_release: number }, { board_id: string; id: string; name: string; position: number; auto_release: number }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<insertColumn.Row> & {
  readonly source: string;
  readonly "~standard": insertColumn.StandardQuery;
};
export declare namespace insertColumn {
  type Params = { board_id: string; id: string; name: string; position: number; auto_release: number };
  type Row = { board_id: string; id: string; name: string; position: number; auto_release: number };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "position"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "auto_release"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * The stock columns of a new board (FR5a). Only Done is flagged auto_release.
 * A global config that changes the defaults goes through insert_column instead.
 *
 * ```sql
 * insert into columns (board_id, id, name, position, auto_release)
 * select :board_id::text, v.id, v.name, v.position, v.auto_release
 * from (
 *   select 'backlog' as id, 'Backlog' as name, 0 as position, 0 as auto_release
 *   union all select 'todo', 'Todo', 1, 0
 *   union all select 'in-progress', 'In Progress', 2, 0
 *   union all select 'review', 'Review', 3, 0
 *   union all select 'done', 'Done', 4, 1
 * ) as v
 * ```
 */
export const insertDefaultColumns = reylo.defineSqliteQuery({
  sql: "-- The stock columns of a new board (FR5a). Only Done is flagged auto_release.\n-- A global config that changes the defaults goes through insert_column instead.\ninsert into columns (board_id, id, name, position, auto_release)\nselect :board_id::text, v.id, v.name, v.position, v.auto_release\nfrom (\n  select 'backlog' as id, 'Backlog' as name, 0 as position, 0 as auto_release\n  union all select 'todo', 'Todo', 1, 0\n  union all select 'in-progress', 'In Progress', 2, 0\n  union all select 'review', 'Review', 3, 0\n  union all select 'done', 'Done', 4, 1\n) as v\n",
  params: ["board_id"],
  cardinality: "none",
  text: "-- The stock columns of a new board (FR5a). Only Done is flagged auto_release.\n-- A global config that changes the defaults goes through insert_column instead.\ninsert into columns (board_id, id, name, position, auto_release)\nselect CAST(? AS TEXT), v.id, v.name, v.position, v.auto_release\nfrom (\n  select 'backlog' as id, 'Backlog' as name, 0 as position, 0 as auto_release\n  union all select 'todo', 'Todo', 1, 0\n  union all select 'in-progress', 'In Progress', 2, 0\n  union all select 'review', 'Review', 3, 0\n  union all select 'done', 'Done', 4, 1\n) as v",
  order: ["board_id"],
  marks: [[237,238]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/insert_default_columns.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<insertDefaultColumns.Row> & {
  readonly source: string;
  readonly "~standard": insertDefaultColumns.StandardQuery;
};
export declare namespace insertDefaultColumns {
  type Params = { board_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * The stock relationship type of a new board (FR14, RFC-0002 section 3): blocks / is-blocked-by (decided 2026-12-20).
 * links.type stores the row id; the inverse name is for display and input only.
 *
 * ```sql
 * insert into reltypes (board_id, id, name, inverse)
 * values (:board_id::text, 'blocks', 'blocks', 'is-blocked-by')
 * ```
 */
export const insertDefaultReltypes = reylo.defineSqliteQuery({
  sql: "-- The stock relationship type of a new board (FR14, RFC-0002 section 3): blocks / is-blocked-by (decided 2026-12-20).\n-- links.type stores the row id; the inverse name is for display and input only.\ninsert into reltypes (board_id, id, name, inverse)\nvalues (:board_id::text, 'blocks', 'blocks', 'is-blocked-by')\n",
  params: ["board_id"],
  cardinality: "none",
  text: "-- The stock relationship type of a new board (FR14, RFC-0002 section 3): blocks / is-blocked-by (decided 2026-12-20).\n-- links.type stores the row id; the inverse name is for display and input only.\ninsert into reltypes (board_id, id, name, inverse)\nvalues (CAST(? AS TEXT), 'blocks', 'blocks', 'is-blocked-by')",
  order: ["board_id"],
  marks: [[264,265]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/insert_default_reltypes.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["rowid"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "reltypes" };
}>> & QueryColumns<insertDefaultReltypes.Row> & {
  readonly source: string;
  readonly "~standard": insertDefaultReltypes.StandardQuery;
};
export declare namespace insertDefaultReltypes {
  type Params = { board_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["rowid"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "reltypes" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * insert into reltypes (board_id, id, name, inverse)
 * values (:board_id::text, :id::text, :name::text, :inverse::text)
 * returning board_id, id, name, inverse
 * ```
 */
export const insertReltype = reylo.defineSqliteQuery({
  sql: "insert into reltypes (board_id, id, name, inverse)\nvalues (:board_id::text, :id::text, :name::text, :inverse::text)\nreturning board_id, id, name, inverse\n",
  params: ["board_id","id","name","inverse"],
  cardinality: "one",
  text: "insert into reltypes (board_id, id, name, inverse)\nvalues (CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT), CAST(? AS TEXT))\nreturning board_id, id, name, inverse",
  order: ["board_id","id","name","inverse"],
  marks: [[64,65],[81,82],[98,99],[115,116]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"inverse":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["board_id","text"],["id","text"],["name","text"],["inverse","text"]],
  row: (v) => ({ "board_id": v[0], "id": v[1], "name": v[2], "inverse": v[3] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/insert_reltype.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; id: string; name: string; inverse: string }, { board_id: string; id: string; name: string; inverse: string }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["rowid"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "reltypes" };
}>> & QueryColumns<insertReltype.Row> & {
  readonly source: string;
  readonly "~standard": insertReltype.StandardQuery;
};
export declare namespace insertReltype {
  type Params = { board_id: string; id: string; name: string; inverse: string };
  type Row = { board_id: string; id: string; name: string; inverse: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["rowid"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "reltypes" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "inverse"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * insert into ticket_bodies (ticket_id, body) values (:ticket_id::text, :body::text) returning ticket_id, body
 * ```
 */
export const insertTicketBody = reylo.defineSqliteQuery({
  sql: "insert into ticket_bodies (ticket_id, body) values (:ticket_id::text, :body::text) returning ticket_id, body\n",
  params: ["ticket_id","body"],
  cardinality: "one",
  text: "insert into ticket_bodies (ticket_id, body) values (CAST(? AS TEXT), CAST(? AS TEXT)) returning ticket_id, body",
  order: ["ticket_id","body"],
  marks: [[57,58],[74,75]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"body":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["body","text"]],
  row: (v) => ({ "ticket_id": v[0], "body": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/bodies/insert_ticket_body.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string; body: string }, { ticket_id: string; body: string }, "one", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["body"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "ticket_bodies" };
}>> & QueryColumns<insertTicketBody.Row> & {
  readonly source: string;
  readonly "~standard": insertTicketBody.StandardQuery;
};
export declare namespace insertTicketBody {
  type Params = { ticket_id: string; body: string };
  type Row = { ticket_id: string; body: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["body"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "ticket_bodies" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "body"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * select max(rank) as rank from tickets where board_id = :board_id::text and column_id = :column_id::text and archived = 0
 * ```
 */
export const lastRankInColumn = reylo.defineSqliteQuery({
  sql: "select max(rank) as rank from tickets where board_id = :board_id::text and column_id = :column_id::text and archived = 0\n",
  params: ["board_id","column_id"],
  cardinality: "one",
  readOnly: true,
  text: "select max(rank) as rank from tickets where board_id = CAST(? AS TEXT) and column_id = CAST(? AS TEXT) and archived = 0",
  order: ["board_id","column_id"],
  marks: [[60,61],[92,93]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["rank","text"]],
  row: (v) => ({ "rank": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/tickets/last_rank_in_column.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; column_id: string }, { rank: string | null }, "one", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<lastRankInColumn.Row> & {
  readonly source: string;
  readonly "~standard": lastRankInColumn.StandardQuery;
};
export declare namespace lastRankInColumn {
  type Params = { board_id: string; column_id: string };
  type Row = { rank: string | null };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * A page of archived tickets by ticket number. They have no place on the board, so their columns
 * and ranks play no part in the order; the number only keeps the pages stable.
 * Keyset paging, no OFFSET: after is the last number shown, or 0 for the first page.
 * The filters mean the same as in list_tickets.
 *
 * ```sql
 * select
 *   t.id, t.title, t.column_id, t.number, t.rank, t.rev,
 *   (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,
 *   cl.holder as claim_holder,
 *   coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale
 * from tickets t
 * join boards b on b.id = t.board_id
 * left join claims cl on cl.ticket_id = t.id
 * where t.board_id = :board_id::text
 *   and t.archived = 1
 *   and (:column_id::nullable(text) is null or t.column_id = :column_id::nullable(text))
 *   and (:tags::nullable(text) is null
 *        or exists (select 1 from tags g, json_each(:tags::nullable(text)) j
 *                   where g.ticket_id = t.id and g.tag = j.value))
 *   and (:has_link::nullable(text) is null
 *        or not exists (
 *          select 1 from json_each(:has_link::nullable(text)) j
 *          where not (
 *            (json_extract(j.value, '$.side') in ('from', 'both')
 *             and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))
 *            or (json_extract(j.value, '$.side') in ('to', 'both')
 *                and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type'))))))
 *   and (:no_link::nullable(text) is null
 *        or not exists (
 *          select 1 from json_each(:no_link::nullable(text)) j
 *          where (json_extract(j.value, '$.side') in ('from', 'both')
 *                 and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))
 *             or (json_extract(j.value, '$.side') in ('to', 'both')
 *                 and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type')))))
 *   and (:claimed::nullable(integer) is null or (cl.ticket_id is not null) = (:claimed::nullable(integer) = 1))
 *   and (:stale::nullable(integer) is null
 *        or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) = :stale::nullable(integer))
 *   and t.number > :after::integer
 * order by t.number
 * limit :limit::integer
 * ```
 */
export const listArchivedTickets = reylo.defineSqliteQuery({
  sql: "-- A page of archived tickets by ticket number. They have no place on the board, so their columns\n-- and ranks play no part in the order; the number only keeps the pages stable.\n-- Keyset paging, no OFFSET: after is the last number shown, or 0 for the first page.\n-- The filters mean the same as in list_tickets.\nselect\n  t.id, t.title, t.column_id, t.number, t.rank, t.rev,\n  (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,\n  cl.holder as claim_holder,\n  coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale\nfrom tickets t\njoin boards b on b.id = t.board_id\nleft join claims cl on cl.ticket_id = t.id\nwhere t.board_id = :board_id::text\n  and t.archived = 1\n  and (:column_id::nullable(text) is null or t.column_id = :column_id::nullable(text))\n  and (:tags::nullable(text) is null\n       or exists (select 1 from tags g, json_each(:tags::nullable(text)) j\n                  where g.ticket_id = t.id and g.tag = j.value))\n  and (:has_link::nullable(text) is null\n       or not exists (\n         select 1 from json_each(:has_link::nullable(text)) j\n         where not (\n           (json_extract(j.value, '$.side') in ('from', 'both')\n            and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n           or (json_extract(j.value, '$.side') in ('to', 'both')\n               and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type'))))))\n  and (:no_link::nullable(text) is null\n       or not exists (\n         select 1 from json_each(:no_link::nullable(text)) j\n         where (json_extract(j.value, '$.side') in ('from', 'both')\n                and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n            or (json_extract(j.value, '$.side') in ('to', 'both')\n                and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type')))))\n  and (:claimed::nullable(integer) is null or (cl.ticket_id is not null) = (:claimed::nullable(integer) = 1))\n  and (:stale::nullable(integer) is null\n       or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) = :stale::nullable(integer))\n  and t.number > :after::integer\norder by t.number\nlimit :limit::integer\n",
  params: ["now","board_id","column_id","tags","has_link","no_link","claimed","stale","after","limit"],
  cardinality: "many",
  readOnly: true,
  text: "-- A page of archived tickets by ticket number. They have no place on the board, so their columns\n-- and ranks play no part in the order; the number only keeps the pages stable.\n-- Keyset paging, no OFFSET: after is the last number shown, or 0 for the first page.\n-- The filters mean the same as in list_tickets.\nselect\n  t.id, t.title, t.column_id, t.number, t.rank, t.rev,\n  (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,\n  cl.holder as claim_holder,\n  coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(CAST(? AS TEXT)), 0) as stale\nfrom tickets t\njoin boards b on b.id = t.board_id\nleft join claims cl on cl.ticket_id = t.id\nwhere t.board_id = CAST(? AS TEXT)\n  and t.archived = 1\n  and (CAST(? AS TEXT) is null or t.column_id = CAST(? AS TEXT))\n  and (CAST(? AS TEXT) is null\n       or exists (select 1 from tags g, json_each(CAST(? AS TEXT)) j\n                  where g.ticket_id = t.id and g.tag = j.value))\n  and (CAST(? AS TEXT) is null\n       or not exists (\n         select 1 from json_each(CAST(? AS TEXT)) j\n         where not (\n           (json_extract(j.value, '$.side') in ('from', 'both')\n            and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n           or (json_extract(j.value, '$.side') in ('to', 'both')\n               and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type'))))))\n  and (CAST(? AS TEXT) is null\n       or not exists (\n         select 1 from json_each(CAST(? AS TEXT)) j\n         where (json_extract(j.value, '$.side') in ('from', 'both')\n                and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n            or (json_extract(j.value, '$.side') in ('to', 'both')\n                and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type')))))\n  and (CAST(? AS INTEGER) is null or (cl.ticket_id is not null) = (CAST(? AS INTEGER) = 1))\n  and (CAST(? AS INTEGER) is null\n       or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(CAST(? AS TEXT)), 0) = CAST(? AS INTEGER))\n  and t.number > CAST(? AS INTEGER)\norder by t.number\nlimit CAST(? AS INTEGER)",
  order: ["now","board_id","column_id","column_id","tags","tags","has_link","has_link","no_link","no_link","claimed","claimed","stale","now","stale","after","limit"],
  marks: [[603,604],[745,746],[789,790],[830,831],[854,855],[928,929],[1019,1020],[1099,1100],[1511,1512],[1591,1592],[1991,1992],[2051,2052],[2083,2084],[2199,2200],[2222,2223],[2259,2260],[2302,2303]],
  inputs: {"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"tags":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"has_link":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"no_link":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"claimed":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":true},"stale":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":true},"after":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"limit":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false}},
  columns: [["id","text"],["title","text"],["column_id","text"],["number","int"],["rank","text"],["rev","int"],["tags","json"],["claim_holder","text"],["stale","int"]],
  row: (v) => ({ "id": v[0], "title": v[1], "column_id": v[2], "number": v[3], "rank": v[4], "rev": v[5], "tags": v[6], "claim_holder": v[7], "stale": v[8] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true,"limit":true},
  source: "src/queries/tickets/list_archived_tickets.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ now: string; board_id: string; column_id?: string | null; tags?: string | null; has_link?: string | null; no_link?: string | null; claimed?: number | null; stale?: number | null; after: number; limit: number }, { id: string; title: string; column_id: string; number: number; rank: string; rev: number; tags: string[]; claim_holder: string | null; stale: number }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listArchivedTickets.Row> & {
  readonly source: string;
  readonly "~standard": listArchivedTickets.StandardQuery;
};
export declare namespace listArchivedTickets {
  type Params = { now: string; board_id: string; column_id?: string | null; tags?: string | null; has_link?: string | null; no_link?: string | null; claimed?: number | null; stale?: number | null; after: number; limit: number };
  type Row = { id: string; title: string; column_id: string; number: number; rank: string; rev: number; tags: string[]; claim_holder: string | null; stale: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "tags"; decode(value: string | number | bigint | Uint8Array): string[] }, { readonly name: "claim_holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "stale"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select tag, count(*) as tickets from tags where board_id = :board_id::text group by tag order by tag
 * ```
 */
export const listBoardTags = reylo.defineSqliteQuery({
  sql: "select tag, count(*) as tickets from tags where board_id = :board_id::text group by tag order by tag\n",
  params: ["board_id"],
  cardinality: "many",
  readOnly: true,
  text: "select tag, count(*) as tickets from tags where board_id = CAST(? AS TEXT) group by tag order by tag",
  order: ["board_id"],
  marks: [[64,65]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["tag","text"],["tickets","int"]],
  row: (v) => ({ "tag": v[0], "tickets": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/tags/list_board_tags.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, { tag: string; tickets: number }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listBoardTags.Row> & {
  readonly source: string;
  readonly "~standard": listBoardTags.StandardQuery;
};
export declare namespace listBoardTags {
  type Params = { board_id: string };
  type Row = { tag: string; tickets: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "tag"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "tickets"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select id, name from boards order by id
 * ```
 */
export const listBoards = reylo.defineSqliteQuery({
  sql: "select id, name from boards order by id\n",
  params: [],
  cardinality: "many",
  readOnly: true,
  text: "select id, name from boards order by id",
  order: [],
  marks: [],
  inputs: {},
  columns: [["id","text"],["name","text"]],
  row: (v) => ({ "id": v[0], "name": v[1] }),
  outer: {"order":true},
  source: "src/queries/boards/list_boards.sql",
  sqlcommenter: true,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<Record<string, never>, { id: string; name: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listBoards.Row> & {
  readonly source: string;
  readonly "~standard": listBoards.StandardQuery;
};
export declare namespace listBoards {
  type Params = Record<string, never>;
  type Row = { id: string; name: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * select id, ticket_id, action, holder, performed_by, at from claim_log where ticket_id = :ticket_id::text order by id desc
 * ```
 */
export const listClaimLog = reylo.defineSqliteQuery({
  sql: "select id, ticket_id, action, holder, performed_by, at from claim_log where ticket_id = :ticket_id::text order by id desc\n",
  params: ["ticket_id"],
  cardinality: "many",
  readOnly: true,
  text: "select id, ticket_id, action, holder, performed_by, at from claim_log where ticket_id = CAST(? AS TEXT) order by id desc",
  order: ["ticket_id"],
  marks: [[93,94]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","int"],["ticket_id","text"],["action","text"],["holder","text"],["performed_by","text"],["at","text"]],
  row: (v) => ({ "id": v[0], "ticket_id": v[1], "action": v[2], "holder": v[3], "performed_by": v[4], "at": v[5] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/claim_log/list_claim_log.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string }, { id: number; ticket_id: string; action: string; holder: string; performed_by: string; at: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listClaimLog.Row> & {
  readonly source: string;
  readonly "~standard": listClaimLog.StandardQuery;
};
export declare namespace listClaimLog {
  type Params = { ticket_id: string };
  type Row = { id: number; ticket_id: string; action: string; holder: string; performed_by: string; at: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "action"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "performed_by"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "at"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Ranks of a column in order, for placing a ticket between two others.
 *
 * ```sql
 * select id, rank from tickets
 * where board_id = :board_id::text and column_id = :column_id::text and archived = 0
 * order by rank, id
 * ```
 */
export const listColumnRanks = reylo.defineSqliteQuery({
  sql: "-- Ranks of a column in order, for placing a ticket between two others.\nselect id, rank from tickets\nwhere board_id = :board_id::text and column_id = :column_id::text and archived = 0\norder by rank, id\n",
  params: ["board_id","column_id"],
  cardinality: "many",
  readOnly: true,
  text: "-- Ranks of a column in order, for placing a ticket between two others.\nselect id, rank from tickets\nwhere board_id = CAST(? AS TEXT) and column_id = CAST(? AS TEXT) and archived = 0\norder by rank, id",
  order: ["board_id","column_id"],
  marks: [[123,124],[155,156]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["rank","text"]],
  row: (v) => ({ "id": v[0], "rank": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/tickets/list_column_ranks.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; column_id: string }, { id: string; rank: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listColumnRanks.Row> & {
  readonly source: string;
  readonly "~standard": listColumnRanks.StandardQuery;
};
export declare namespace listColumnRanks {
  type Params = { board_id: string; column_id: string };
  type Row = { id: string; rank: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Every ticket in a column, archived included, in board order, for moving a column's tickets (FR5b).
 *
 * ```sql
 * select id, rank, updated, archived from tickets
 * where board_id = :board_id::text and column_id = :column_id::text
 * order by rank, id
 * ```
 */
export const listColumnTicketsForMove = reylo.defineSqliteQuery({
  sql: "-- Every ticket in a column, archived included, in board order, for moving a column's tickets (FR5b).\nselect id, rank, updated, archived from tickets\nwhere board_id = :board_id::text and column_id = :column_id::text\norder by rank, id\n",
  params: ["board_id","column_id"],
  cardinality: "many",
  readOnly: true,
  text: "-- Every ticket in a column, archived included, in board order, for moving a column's tickets (FR5b).\nselect id, rank, updated, archived from tickets\nwhere board_id = CAST(? AS TEXT) and column_id = CAST(? AS TEXT)\norder by rank, id",
  order: ["board_id","column_id"],
  marks: [[172,173],[204,205]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["rank","text"],["updated","text"],["archived","int"]],
  row: (v) => ({ "id": v[0], "rank": v[1], "updated": v[2], "archived": v[3] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/columns/list_column_tickets_for_move.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; column_id: string }, { id: string; rank: string; updated: string; archived: number }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listColumnTicketsForMove.Row> & {
  readonly source: string;
  readonly "~standard": listColumnTicketsForMove.StandardQuery;
};
export declare namespace listColumnTicketsForMove {
  type Params = { board_id: string; column_id: string };
  type Row = { id: string; rank: string; updated: string; archived: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "updated"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select board_id, id, name, position, auto_release from columns where board_id = :board_id::text order by position
 * ```
 */
export const listColumns = reylo.defineSqliteQuery({
  sql: "select board_id, id, name, position, auto_release from columns where board_id = :board_id::text order by position\n",
  params: ["board_id"],
  cardinality: "many",
  readOnly: true,
  text: "select board_id, id, name, position, auto_release from columns where board_id = CAST(? AS TEXT) order by position",
  order: ["board_id"],
  marks: [[85,86]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["board_id","text"],["id","text"],["name","text"],["position","int"],["auto_release","int"]],
  row: (v) => ({ "board_id": v[0], "id": v[1], "name": v[2], "position": v[3], "auto_release": v[4] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/columns/list_columns.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, { board_id: string; id: string; name: string; position: number; auto_release: number }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listColumns.Row> & {
  readonly source: string;
  readonly "~standard": listColumns.StandardQuery;
};
export declare namespace listColumns {
  type Params = { board_id: string };
  type Row = { board_id: string; id: string; name: string; position: number; auto_release: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "position"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "auto_release"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * select board_id, id, name, inverse from reltypes where board_id = :board_id::text order by id
 * ```
 */
export const listReltypes = reylo.defineSqliteQuery({
  sql: "select board_id, id, name, inverse from reltypes where board_id = :board_id::text order by id\n",
  params: ["board_id"],
  cardinality: "many",
  readOnly: true,
  text: "select board_id, id, name, inverse from reltypes where board_id = CAST(? AS TEXT) order by id",
  order: ["board_id"],
  marks: [[71,72]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["board_id","text"],["id","text"],["name","text"],["inverse","text"]],
  row: (v) => ({ "board_id": v[0], "id": v[1], "name": v[2], "inverse": v[3] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/columns/list_reltypes.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, { board_id: string; id: string; name: string; inverse: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listReltypes.Row> & {
  readonly source: string;
  readonly "~standard": listReltypes.StandardQuery;
};
export declare namespace listReltypes {
  type Params = { board_id: string };
  type Row = { board_id: string; id: string; name: string; inverse: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "inverse"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Claims older than the board's stale threshold. Information only: the app never acts on it (FR19).
 *
 * ```sql
 * select c.ticket_id, c.holder, c.claimed_at
 * from claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id
 * where t.board_id = :board_id::text
 *   and unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text)
 * order by c.claimed_at, c.ticket_id
 * ```
 */
export const listStaleClaims = reylo.defineSqliteQuery({
  sql: "-- Claims older than the board's stale threshold. Information only: the app never acts on it (FR19).\nselect c.ticket_id, c.holder, c.claimed_at\nfrom claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id\nwhere t.board_id = :board_id::text\n  and unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text)\norder by c.claimed_at, c.ticket_id\n",
  params: ["board_id","now"],
  cardinality: "many",
  readOnly: true,
  text: "-- Claims older than the board's stale threshold. Information only: the app never acts on it (FR19).\nselect c.ticket_id, c.holder, c.claimed_at\nfrom claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id\nwhere t.board_id = CAST(? AS TEXT)\n  and unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(CAST(? AS TEXT))\norder by c.claimed_at, c.ticket_id",
  order: ["board_id","now"],
  marks: [[254,255],[345,346]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"],["claimed_at","text"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1], "claimed_at": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/claims/list_stale_claims.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; now: string }, { ticket_id: string; holder: string; claimed_at: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listStaleClaims.Row> & {
  readonly source: string;
  readonly "~standard": listStaleClaims.StandardQuery;
};
export declare namespace listStaleClaims {
  type Params = { board_id: string; now: string };
  type Row = { ticket_id: string; holder: string; claimed_at: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Both directions of a ticket's links. direction is out for from_id = the ticket, in for to_id.
 *
 * ```sql
 * select 'out' as direction, type, to_id as other_id from links where from_id = :id::text
 * union all
 * select 'in' as direction, type, from_id as other_id from links where to_id = :id::text
 * order by direction, type, other_id
 * ```
 */
export const listTicketLinks = reylo.defineSqliteQuery({
  sql: "-- Both directions of a ticket's links. direction is out for from_id = the ticket, in for to_id.\nselect 'out' as direction, type, to_id as other_id from links where from_id = :id::text\nunion all\nselect 'in' as direction, type, from_id as other_id from links where to_id = :id::text\norder by direction, type, other_id\n",
  params: ["id"],
  cardinality: "many",
  readOnly: true,
  text: "-- Both directions of a ticket's links. direction is out for from_id = the ticket, in for to_id.\nselect 'out' as direction, type, to_id as other_id from links where from_id = CAST(? AS TEXT)\nunion all\nselect 'in' as direction, type, from_id as other_id from links where to_id = CAST(? AS TEXT)\norder by direction, type, other_id",
  order: ["id","id"],
  marks: [[180,181],[283,284]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["direction","text"],["type","text"],["other_id","text"]],
  row: (v) => ({ "direction": v[0], "type": v[1], "other_id": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/links/list_ticket_links.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string }, { direction: "out" | "in"; type: string; other_id: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listTicketLinks.Row> & {
  readonly source: string;
  readonly "~standard": listTicketLinks.StandardQuery;
};
export declare namespace listTicketLinks {
  type Params = { id: string };
  type Row = { direction: "out" | "in"; type: string; other_id: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "direction"; decode(value: string | number | bigint | Uint8Array): "out" | "in" }, { readonly name: "type"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "other_id"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * select tag from tags where ticket_id = :ticket_id::text order by tag
 * ```
 */
export const listTicketTags = reylo.defineSqliteQuery({
  sql: "select tag from tags where ticket_id = :ticket_id::text order by tag\n",
  params: ["ticket_id"],
  cardinality: "many",
  readOnly: true,
  text: "select tag from tags where ticket_id = CAST(? AS TEXT) order by tag",
  order: ["ticket_id"],
  marks: [[44,45]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["tag","text"]],
  row: (v) => ({ "tag": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "src/queries/tags/list_ticket_tags.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string }, { tag: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listTicketTags.Row> & {
  readonly source: string;
  readonly "~standard": listTicketTags.StandardQuery;
};
export declare namespace listTicketTags {
  type Params = { ticket_id: string };
  type Row = { tag: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "tag"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * A page of ticket summaries in board order: column position, rank, ID (FR22a).
 * Keyset paging, no OFFSET. read_to says how far each column was read: a JSON array of
 * [column ID, rank, ticket ID]; the page starts after that rank and ID. A column that is not in it is unread.
 * Null (the first page) means nothing was read. Column IDs never change, so a page stays right
 * when columns are added, moved or removed between two pages.
 * One query shape: SQLite walks the columns by position and seeks tickets by (column, rank, ID).
 * Every position is 0 or more; saying so is what makes SQLite start from the columns, so nothing is sorted.
 * Never reads ticket_bodies (NFR3). Null filters are off.
 * claimed: 1 only claimed, 0 only unclaimed. stale: 1 only stale claims.
 * archived: 1 only archived tickets, 0 only non-archived; the two never mix (OQ-55).
 * has_link / no_link: a JSON array of {type, side} (core-resolved from the type names), or null for no filter.
 * side is 'from' (links.from_id is the ticket), 'to' (links.to_id) or 'both' (symmetric type).
 * has_link: the ticket has a link for every entry. no_link: it has a link for none.
 * tags: a JSON array of tags, any of them matches. Null (or an empty list, which the core turns into null) is no filter.
 *
 * ```sql
 * select
 *   t.id, t.title, t.column_id, c.position as column_position, t.rank, t.archived, t.rev,
 *   (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,
 *   cl.holder as claim_holder,
 *   cl.claimed_at as claimed_at,
 *   coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale
 * from tickets t
 * join boards b on b.id = t.board_id
 * join columns c on c.board_id = t.board_id and c.id = t.column_id
 * left join claims cl on cl.ticket_id = t.id
 * where t.board_id = :board_id::text
 *   and t.archived = :archived::integer
 *   and (:column_id::nullable(text) is null or t.column_id = :column_id::nullable(text))
 *   and (:tags::nullable(text) is null
 *        or exists (select 1 from tags g, json_each(:tags::nullable(text)) j
 *                   where g.ticket_id = t.id and g.tag = j.value))
 *   and (:has_link::nullable(text) is null
 *        or not exists (
 *          select 1 from json_each(:has_link::nullable(text)) j
 *          where not (
 *            (json_extract(j.value, '$.side') in ('from', 'both')
 *             and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))
 *            or (json_extract(j.value, '$.side') in ('to', 'both')
 *                and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type'))))))
 *   and (:no_link::nullable(text) is null
 *        or not exists (
 *          select 1 from json_each(:no_link::nullable(text)) j
 *          where (json_extract(j.value, '$.side') in ('from', 'both')
 *                 and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))
 *             or (json_extract(j.value, '$.side') in ('to', 'both')
 *                 and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type')))))
 *   and (:claimed::nullable(integer) is null or (cl.ticket_id is not null) = (:claimed::nullable(integer) = 1))
 *   and (:stale::nullable(integer) is null
 *        or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) = :stale::nullable(integer))
 *   and c.position >= 0
 *   and (t.rank, t.id) > (
 *     coalesce((select json_extract(j.value, '$[1]') from json_each(:read_to::nullable(text)) j
 *               where json_extract(j.value, '$[0]') = c.id), ''),
 *     coalesce((select json_extract(j.value, '$[2]') from json_each(:read_to::nullable(text)) j
 *               where json_extract(j.value, '$[0]') = c.id), ''))
 * order by c.position, t.rank, t.id
 * limit :limit::integer
 * ```
 */
export const listTickets = reylo.defineSqliteQuery({
  sql: "-- A page of ticket summaries in board order: column position, rank, ID (FR22a).\n-- Keyset paging, no OFFSET. read_to says how far each column was read: a JSON array of\n-- [column ID, rank, ticket ID]; the page starts after that rank and ID. A column that is not in it is unread.\n-- Null (the first page) means nothing was read. Column IDs never change, so a page stays right\n-- when columns are added, moved or removed between two pages.\n-- One query shape: SQLite walks the columns by position and seeks tickets by (column, rank, ID).\n-- Every position is 0 or more; saying so is what makes SQLite start from the columns, so nothing is sorted.\n-- Never reads ticket_bodies (NFR3). Null filters are off.\n-- claimed: 1 only claimed, 0 only unclaimed. stale: 1 only stale claims.\n-- archived: 1 only archived tickets, 0 only non-archived; the two never mix (OQ-55).\n-- has_link / no_link: a JSON array of {type, side} (core-resolved from the type names), or null for no filter.\n-- side is 'from' (links.from_id is the ticket), 'to' (links.to_id) or 'both' (symmetric type).\n-- has_link: the ticket has a link for every entry. no_link: it has a link for none.\n-- tags: a JSON array of tags, any of them matches. Null (or an empty list, which the core turns into null) is no filter.\nselect\n  t.id, t.title, t.column_id, c.position as column_position, t.rank, t.archived, t.rev,\n  (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,\n  cl.holder as claim_holder,\n  cl.claimed_at as claimed_at,\n  coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale\nfrom tickets t\njoin boards b on b.id = t.board_id\njoin columns c on c.board_id = t.board_id and c.id = t.column_id\nleft join claims cl on cl.ticket_id = t.id\nwhere t.board_id = :board_id::text\n  and t.archived = :archived::integer\n  and (:column_id::nullable(text) is null or t.column_id = :column_id::nullable(text))\n  and (:tags::nullable(text) is null\n       or exists (select 1 from tags g, json_each(:tags::nullable(text)) j\n                  where g.ticket_id = t.id and g.tag = j.value))\n  and (:has_link::nullable(text) is null\n       or not exists (\n         select 1 from json_each(:has_link::nullable(text)) j\n         where not (\n           (json_extract(j.value, '$.side') in ('from', 'both')\n            and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n           or (json_extract(j.value, '$.side') in ('to', 'both')\n               and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type'))))))\n  and (:no_link::nullable(text) is null\n       or not exists (\n         select 1 from json_each(:no_link::nullable(text)) j\n         where (json_extract(j.value, '$.side') in ('from', 'both')\n                and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n            or (json_extract(j.value, '$.side') in ('to', 'both')\n                and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type')))))\n  and (:claimed::nullable(integer) is null or (cl.ticket_id is not null) = (:claimed::nullable(integer) = 1))\n  and (:stale::nullable(integer) is null\n       or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) = :stale::nullable(integer))\n  and c.position >= 0\n  and (t.rank, t.id) > (\n    coalesce((select json_extract(j.value, '$[1]') from json_each(:read_to::nullable(text)) j\n              where json_extract(j.value, '$[0]') = c.id), ''),\n    coalesce((select json_extract(j.value, '$[2]') from json_each(:read_to::nullable(text)) j\n              where json_extract(j.value, '$[0]') = c.id), ''))\norder by c.position, t.rank, t.id\nlimit :limit::integer\n",
  params: ["now","board_id","archived","column_id","tags","has_link","no_link","claimed","stale","read_to","limit"],
  cardinality: "many",
  readOnly: true,
  text: "-- A page of ticket summaries in board order: column position, rank, ID (FR22a).\n-- Keyset paging, no OFFSET. read_to says how far each column was read: a JSON array of\n-- [column ID, rank, ticket ID]; the page starts after that rank and ID. A column that is not in it is unread.\n-- Null (the first page) means nothing was read. Column IDs never change, so a page stays right\n-- when columns are added, moved or removed between two pages.\n-- One query shape: SQLite walks the columns by position and seeks tickets by (column, rank, ID).\n-- Every position is 0 or more; saying so is what makes SQLite start from the columns, so nothing is sorted.\n-- Never reads ticket_bodies (NFR3). Null filters are off.\n-- claimed: 1 only claimed, 0 only unclaimed. stale: 1 only stale claims.\n-- archived: 1 only archived tickets, 0 only non-archived; the two never mix (OQ-55).\n-- has_link / no_link: a JSON array of {type, side} (core-resolved from the type names), or null for no filter.\n-- side is 'from' (links.from_id is the ticket), 'to' (links.to_id) or 'both' (symmetric type).\n-- has_link: the ticket has a link for every entry. no_link: it has a link for none.\n-- tags: a JSON array of tags, any of them matches. Null (or an empty list, which the core turns into null) is no filter.\nselect\n  t.id, t.title, t.column_id, c.position as column_position, t.rank, t.archived, t.rev,\n  (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,\n  cl.holder as claim_holder,\n  cl.claimed_at as claimed_at,\n  coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(CAST(? AS TEXT)), 0) as stale\nfrom tickets t\njoin boards b on b.id = t.board_id\njoin columns c on c.board_id = t.board_id and c.id = t.column_id\nleft join claims cl on cl.ticket_id = t.id\nwhere t.board_id = CAST(? AS TEXT)\n  and t.archived = CAST(? AS INTEGER)\n  and (CAST(? AS TEXT) is null or t.column_id = CAST(? AS TEXT))\n  and (CAST(? AS TEXT) is null\n       or exists (select 1 from tags g, json_each(CAST(? AS TEXT)) j\n                  where g.ticket_id = t.id and g.tag = j.value))\n  and (CAST(? AS TEXT) is null\n       or not exists (\n         select 1 from json_each(CAST(? AS TEXT)) j\n         where not (\n           (json_extract(j.value, '$.side') in ('from', 'both')\n            and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n           or (json_extract(j.value, '$.side') in ('to', 'both')\n               and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type'))))))\n  and (CAST(? AS TEXT) is null\n       or not exists (\n         select 1 from json_each(CAST(? AS TEXT)) j\n         where (json_extract(j.value, '$.side') in ('from', 'both')\n                and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))\n            or (json_extract(j.value, '$.side') in ('to', 'both')\n                and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type')))))\n  and (CAST(? AS INTEGER) is null or (cl.ticket_id is not null) = (CAST(? AS INTEGER) = 1))\n  and (CAST(? AS INTEGER) is null\n       or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(CAST(? AS TEXT)), 0) = CAST(? AS INTEGER))\n  and c.position >= 0\n  and (t.rank, t.id) > (\n    coalesce((select json_extract(j.value, '$[1]') from json_each(CAST(? AS TEXT)) j\n              where json_extract(j.value, '$[0]') = c.id), ''),\n    coalesce((select json_extract(j.value, '$[2]') from json_each(CAST(? AS TEXT)) j\n              where json_extract(j.value, '$[0]') = c.id), ''))\norder by c.position, t.rank, t.id\nlimit CAST(? AS INTEGER)",
  order: ["now","board_id","archived","column_id","column_id","tags","tags","has_link","has_link","no_link","no_link","claimed","claimed","stale","now","stale","read_to","read_to","limit"],
  marks: [[1634,1635],[1841,1842],[1876,1877],[1902,1903],[1943,1944],[1967,1968],[2041,2042],[2132,2133],[2212,2213],[2624,2625],[2704,2705],[3104,3105],[3164,3165],[3196,3197],[3312,3313],[3335,3336],[3468,3469],[3617,3618],[3740,3741]],
  inputs: {"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"archived":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"tags":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"has_link":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"no_link":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"claimed":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":true},"stale":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":true},"read_to":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":true},"limit":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false}},
  columns: [["id","text"],["title","text"],["column_id","text"],["column_position","int"],["rank","text"],["archived","int"],["rev","int"],["tags","json"],["claim_holder","text"],["claimed_at","text"],["stale","int"]],
  row: (v) => ({ "id": v[0], "title": v[1], "column_id": v[2], "column_position": v[3], "rank": v[4], "archived": v[5], "rev": v[6], "tags": v[7], "claim_holder": v[8], "claimed_at": v[9], "stale": v[10] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true,"limit":true},
  source: "src/queries/tickets/list_tickets.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ now: string; board_id: string; archived: number; column_id?: string | null; tags?: string | null; has_link?: string | null; no_link?: string | null; claimed?: number | null; stale?: number | null; read_to?: string | null; limit: number }, { id: string; title: string; column_id: string; column_position: number; rank: string; archived: number; rev: number; tags: string[]; claim_holder: string | null; claimed_at: string | null; stale: number }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<listTickets.Row> & {
  readonly source: string;
  readonly "~standard": listTickets.StandardQuery;
};
export declare namespace listTickets {
  type Params = { now: string; board_id: string; archived: number; column_id?: string | null; tags?: string | null; has_link?: string | null; no_link?: string | null; claimed?: number | null; stale?: number | null; read_to?: string | null; limit: number };
  type Row = { id: string; title: string; column_id: string; column_position: number; rank: string; archived: number; rev: number; tags: string[]; claim_holder: string | null; claimed_at: string | null; stale: number };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_position"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "tags"; decode(value: string | number | bigint | Uint8Array): string[] }, { readonly name: "claim_holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "stale"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * Moves every ticket of a column to another, keeping ranks (removing a column, FR5b).
 *
 * ```sql
 * update tickets set column_id = :to_column::text
 * where board_id = :board_id::text and column_id = :from_column::text
 * ```
 */
export const moveColumnTickets = reylo.defineSqliteQuery({
  sql: "-- Moves every ticket of a column to another, keeping ranks (removing a column, FR5b).\nupdate tickets set column_id = :to_column::text\nwhere board_id = :board_id::text and column_id = :from_column::text\n",
  params: ["to_column","board_id","from_column"],
  cardinality: "none",
  text: "-- Moves every ticket of a column to another, keeping ranks (removing a column, FR5b).\nupdate tickets set column_id = CAST(? AS TEXT)\nwhere board_id = CAST(? AS TEXT) and column_id = CAST(? AS TEXT)",
  order: ["to_column","board_id","from_column"],
  marks: [[123,124],[156,157],[188,189]],
  inputs: {"to_column":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"from_column":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/move_column_tickets.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ to_column: string; board_id: string; from_column: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
}>> & QueryColumns<moveColumnTickets.Row> & {
  readonly source: string;
  readonly "~standard": moveColumnTickets.StandardQuery;
};
export declare namespace moveColumnTickets {
  type Params = { to_column: string; board_id: string; from_column: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * Move or reorder: column and rank only. rev does not change (FR12).
 *
 * ```sql
 * update tickets set column_id = :column_id::text, rank = :rank::text, updated = :now::text
 * where id = :id::text
 * returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
 * ```
 */
export const moveTicket = reylo.defineSqliteQuery({
  sql: "-- Move or reorder: column and rank only. rev does not change (FR12).\nupdate tickets set column_id = :column_id::text, rank = :rank::text, updated = :now::text\nwhere id = :id::text\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated\n",
  params: ["column_id","rank","now","id"],
  cardinality: "maybeOne",
  text: "-- Move or reorder: column and rank only. rev does not change (FR12).\nupdate tickets set column_id = CAST(? AS TEXT), rank = CAST(? AS TEXT), updated = CAST(? AS TEXT)\nwhere id = CAST(? AS TEXT)\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated",
  order: ["column_id","rank","now","id"],
  marks: [[106,107],[130,131],[157,158],[184,185]],
  inputs: {"column_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"rank":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["board_id","text"],["number","int"],["title","text"],["column_id","text"],["rank","text"],["archived","int"],["rev","int"],["created","text"],["updated","text"]],
  row: (v) => ({ "id": v[0], "board_id": v[1], "number": v[2], "title": v[3], "column_id": v[4], "rank": v[5], "archived": v[6], "rev": v[7], "created": v[8], "updated": v[9] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tickets/move_ticket.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ column_id: string; rank: string; now: string; id: string }, { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
}>> & QueryColumns<moveTicket.Row> & {
  readonly source: string;
  readonly "~standard": moveTicket.StandardQuery;
};
export declare namespace moveTicket {
  type Params = { column_id: string; rank: string; now: string; id: string };
  type Row = { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "updated"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Issues the next ticket number: increments next_number and returns it.
 *
 * ```sql
 * update boards set next_number = next_number + 1 where id = :id::text
 * returning next_number
 * ```
 */
export const nextTicketNumber = reylo.defineSqliteQuery({
  sql: "-- Issues the next ticket number: increments next_number and returns it.\nupdate boards set next_number = next_number + 1 where id = :id::text\nreturning next_number\n",
  params: ["id"],
  cardinality: "maybeOne",
  text: "-- Issues the next ticket number: increments next_number and returns it.\nupdate boards set next_number = next_number + 1 where id = CAST(? AS TEXT)\nreturning next_number",
  order: ["id"],
  marks: [[137,138]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["next_number","int"]],
  row: (v) => ({ "next_number": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/boards/next_ticket_number.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string }, { next_number: number }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
}>> & QueryColumns<nextTicketNumber.Row> & {
  readonly source: string;
  readonly "~standard": nextTicketNumber.StandardQuery;
};
export declare namespace nextTicketNumber {
  type Params = { id: string };
  type Row = { next_number: number };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "next_number"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * Deletes the ticket and, through the cascades, its body, tags, links and claim.
 * Run delete_ticket_claim_log first: the claim log has no foreign key.
 *
 * ```sql
 * delete from tickets where id = :id::text
 * ```
 */
export const purgeTicket = reylo.defineSqliteQuery({
  sql: "-- Deletes the ticket and, through the cascades, its body, tags, links and claim.\n-- Run delete_ticket_claim_log first: the claim log has no foreign key.\ndelete from tickets where id = :id::text\n",
  params: ["id"],
  cardinality: "none",
  text: "-- Deletes the ticket and, through the cascades, its body, tags, links and claim.\n-- Run delete_ticket_claim_log first: the claim log has no foreign key.\ndelete from tickets where id = CAST(? AS TEXT)",
  order: ["id"],
  marks: [[190,191]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tickets/purge_ticket.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
}>> & QueryColumns<purgeTicket.Row> & {
  readonly source: string;
  readonly "~standard": purgeTicket.StandardQuery;
};
export declare namespace purgeTicket {
  type Params = { id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * The holder claims its own ticket again to restart the clock (FR20).
 *
 * ```sql
 * update claims set claimed_at = :now::text where ticket_id = :ticket_id::text and holder = :holder::text
 * returning ticket_id, holder, claimed_at
 * ```
 */
export const reclaimTicket = reylo.defineSqliteQuery({
  sql: "-- The holder claims its own ticket again to restart the clock (FR20).\nupdate claims set claimed_at = :now::text where ticket_id = :ticket_id::text and holder = :holder::text\nreturning ticket_id, holder, claimed_at\n",
  params: ["now","ticket_id","holder"],
  cardinality: "maybeOne",
  text: "-- The holder claims its own ticket again to restart the clock (FR20).\nupdate claims set claimed_at = CAST(? AS TEXT) where ticket_id = CAST(? AS TEXT) and holder = CAST(? AS TEXT)\nreturning ticket_id, holder, claimed_at",
  order: ["now","ticket_id","holder"],
  marks: [[107,108],[141,142],[170,171]],
  inputs: {"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"holder":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"],["claimed_at","text"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1], "claimed_at": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claims/reclaim_ticket.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ now: string; ticket_id: string; holder: string }, { ticket_id: string; holder: string; claimed_at: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
}>> & QueryColumns<reclaimTicket.Row> & {
  readonly source: string;
  readonly "~standard": reclaimTicket.StandardQuery;
};
export declare namespace reclaimTicket {
  type Params = { now: string; ticket_id: string; holder: string };
  type Row = { ticket_id: string; holder: string; claimed_at: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Releases every claim on a board in one statement (FR23).
 *
 * ```sql
 * delete from claims where ticket_id in (select id from tickets where board_id = :board_id::text)
 * returning ticket_id, holder, claimed_at
 * ```
 */
export const releaseBoardClaims = reylo.defineSqliteQuery({
  sql: "-- Releases every claim on a board in one statement (FR23).\ndelete from claims where ticket_id in (select id from tickets where board_id = :board_id::text)\nreturning ticket_id, holder, claimed_at\n",
  params: ["board_id"],
  cardinality: "many",
  text: "-- Releases every claim on a board in one statement (FR23).\ndelete from claims where ticket_id in (select id from tickets where board_id = CAST(? AS TEXT))\nreturning ticket_id, holder, claimed_at",
  order: ["board_id"],
  marks: [[144,145]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"],["claimed_at","text"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1], "claimed_at": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claims/release_board_claims.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, { ticket_id: string; holder: string; claimed_at: string }, "many", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
}>> & QueryColumns<releaseBoardClaims.Row> & {
  readonly source: string;
  readonly "~standard": releaseBoardClaims.StandardQuery;
};
export declare namespace releaseBoardClaims {
  type Params = { board_id: string };
  type Row = { ticket_id: string; holder: string; claimed_at: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Only the holder can release without force (FR21). Nothing is deleted for anyone else.
 *
 * ```sql
 * delete from claims where ticket_id = :ticket_id::text and holder = :holder::text
 * returning ticket_id, holder, claimed_at
 * ```
 */
export const releaseClaimByHolder = reylo.defineSqliteQuery({
  sql: "-- Only the holder can release without force (FR21). Nothing is deleted for anyone else.\ndelete from claims where ticket_id = :ticket_id::text and holder = :holder::text\nreturning ticket_id, holder, claimed_at\n",
  params: ["ticket_id","holder"],
  cardinality: "maybeOne",
  text: "-- Only the holder can release without force (FR21). Nothing is deleted for anyone else.\ndelete from claims where ticket_id = CAST(? AS TEXT) and holder = CAST(? AS TEXT)\nreturning ticket_id, holder, claimed_at",
  order: ["ticket_id","holder"],
  marks: [[131,132],[160,161]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"holder":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["holder","text"],["claimed_at","text"]],
  row: (v) => ({ "ticket_id": v[0], "holder": v[1], "claimed_at": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/claims/release_claim_by_holder.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string; holder: string }, { ticket_id: string; holder: string; claimed_at: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
}>> & QueryColumns<releaseClaimByHolder.Row> & {
  readonly source: string;
  readonly "~standard": releaseClaimByHolder.StandardQuery;
};
export declare namespace releaseClaimByHolder {
  type Params = { ticket_id: string; holder: string };
  type Row = { ticket_id: string; holder: string; claimed_at: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["claimed_at"] | readonly ["holder"] | readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "claims" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "holder"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "claimed_at"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * delete from columns where board_id = :board_id::text and id = :id::text
 * ```
 */
export const removeColumn = reylo.defineSqliteQuery({
  sql: "delete from columns where board_id = :board_id::text and id = :id::text\n",
  params: ["board_id","id"],
  cardinality: "none",
  text: "delete from columns where board_id = CAST(? AS TEXT) and id = CAST(? AS TEXT)",
  order: ["board_id","id"],
  marks: [[42,43],[67,68]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/remove_column.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<removeColumn.Row> & {
  readonly source: string;
  readonly "~standard": removeColumn.StandardQuery;
};
export declare namespace removeColumn {
  type Params = { board_id: string; id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * delete from links where from_id = :from_id::text and type = :type::text and to_id = :to_id::text
 * ```
 */
export const removeLink = reylo.defineSqliteQuery({
  sql: "delete from links where from_id = :from_id::text and type = :type::text and to_id = :to_id::text\n",
  params: ["from_id","type","to_id"],
  cardinality: "none",
  text: "delete from links where from_id = CAST(? AS TEXT) and type = CAST(? AS TEXT) and to_id = CAST(? AS TEXT)",
  order: ["from_id","type","to_id"],
  marks: [[39,40],[66,67],[94,95]],
  inputs: {"from_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"type":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"to_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/links/remove_link.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ from_id: string; type: string; to_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["rowid"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"]; table: "links" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "links" };
}>> & QueryColumns<removeLink.Row> & {
  readonly source: string;
  readonly "~standard": removeLink.StandardQuery;
};
export declare namespace removeLink {
  type Params = { from_id: string; type: string; to_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["rowid"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["from_id"] | readonly ["to_id"] | readonly ["type"]; table: "links" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"]; table: "links" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "links" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * delete from reltypes where board_id = :board_id::text and id = :id::text
 * ```
 */
export const removeReltype = reylo.defineSqliteQuery({
  sql: "delete from reltypes where board_id = :board_id::text and id = :id::text\n",
  params: ["board_id","id"],
  cardinality: "none",
  text: "delete from reltypes where board_id = CAST(? AS TEXT) and id = CAST(? AS TEXT)",
  order: ["board_id","id"],
  marks: [[43,44],[68,69]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/remove_reltype.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["rowid"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "reltypes" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "reltypes" };
}>> & QueryColumns<removeReltype.Row> & {
  readonly source: string;
  readonly "~standard": removeReltype.StandardQuery;
};
export declare namespace removeReltype {
  type Params = { board_id: string; id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["rowid"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "reltypes" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "reltypes" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * delete from tags where ticket_id = :ticket_id::text and tag = :tag::text
 * ```
 */
export const removeTag = reylo.defineSqliteQuery({
  sql: "delete from tags where ticket_id = :ticket_id::text and tag = :tag::text\n",
  params: ["ticket_id","tag"],
  cardinality: "none",
  text: "delete from tags where ticket_id = CAST(? AS TEXT) and tag = CAST(? AS TEXT)",
  order: ["ticket_id","tag"],
  marks: [[40,41],[66,67]],
  inputs: {"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"tag":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tags/remove_tag.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ ticket_id: string; tag: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "tags" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id", "tag"]; table: "tags" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tags" };
}>> & QueryColumns<removeTag.Row> & {
  readonly source: string;
  readonly "~standard": removeTag.StandardQuery;
};
export declare namespace removeTag {
  type Params = { ticket_id: string; tag: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["board_id"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "tags" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["board_id"] | readonly ["tag"] | readonly ["ticket_id"]; table: "tags" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id", "tag"]; table: "tags" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tags" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * The ID never changes on rename (FR3a).
 *
 * ```sql
 * update boards set name = :name::text where id = :id::text
 * returning id, name
 * ```
 */
export const renameBoard = reylo.defineSqliteQuery({
  sql: "-- The ID never changes on rename (FR3a).\nupdate boards set name = :name::text where id = :id::text\nreturning id, name\n",
  params: ["name","id"],
  cardinality: "maybeOne",
  text: "-- The ID never changes on rename (FR3a).\nupdate boards set name = CAST(? AS TEXT) where id = CAST(? AS TEXT)\nreturning id, name",
  order: ["name","id"],
  marks: [[72,73],[99,100]],
  inputs: {"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["name","text"]],
  row: (v) => ({ "id": v[0], "name": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/boards/rename_board.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ name: string; id: string }, { id: string; name: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
}>> & QueryColumns<renameBoard.Row> & {
  readonly source: string;
  readonly "~standard": renameBoard.StandardQuery;
};
export declare namespace renameBoard {
  type Params = { name: string; id: string };
  type Row = { id: string; name: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * update columns set name = :name::text where board_id = :board_id::text and id = :id::text returning id, name
 * ```
 */
export const renameColumn = reylo.defineSqliteQuery({
  sql: "update columns set name = :name::text where board_id = :board_id::text and id = :id::text returning id, name\n",
  params: ["name","board_id","id"],
  cardinality: "maybeOne",
  text: "update columns set name = CAST(? AS TEXT) where board_id = CAST(? AS TEXT) and id = CAST(? AS TEXT) returning id, name",
  order: ["name","board_id","id"],
  marks: [[31,32],[64,65],[89,90]],
  inputs: {"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["name","text"]],
  row: (v) => ({ "id": v[0], "name": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/rename_column.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ name: string; board_id: string; id: string }, { id: string; name: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<renameColumn.Row> & {
  readonly source: string;
  readonly "~standard": renameColumn.StandardQuery;
};
export declare namespace renameColumn {
  type Params = { name: string; board_id: string; id: string };
  type Row = { id: string; name: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * A null flag is left as it is.
 *
 * ```sql
 * update columns
 * set auto_release = coalesce(:auto_release::nullable(integer), auto_release)
 * where board_id = :board_id::text and id = :id::text
 * returning id, auto_release
 * ```
 */
export const setColumnFlags = reylo.defineSqliteQuery({
  sql: "-- A null flag is left as it is.\nupdate columns\nset auto_release = coalesce(:auto_release::nullable(integer), auto_release)\nwhere board_id = :board_id::text and id = :id::text\nreturning id, auto_release\n",
  params: ["auto_release","board_id","id"],
  cardinality: "maybeOne",
  text: "-- A null flag is left as it is.\nupdate columns\nset auto_release = coalesce(CAST(? AS INTEGER), auto_release)\nwhere board_id = CAST(? AS TEXT) and id = CAST(? AS TEXT)\nreturning id, auto_release",
  order: ["auto_release","board_id","id"],
  marks: [[81,82],[132,133],[157,158]],
  inputs: {"auto_release":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":true},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["auto_release","int"]],
  row: (v) => ({ "id": v[0], "auto_release": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/set_column_flags.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ auto_release?: number | null; board_id: string; id: string }, { id: string; auto_release: number }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<setColumnFlags.Row> & {
  readonly source: string;
  readonly "~standard": setColumnFlags.StandardQuery;
};
export declare namespace setColumnFlags {
  type Params = { auto_release?: number | null; board_id: string; id: string };
  type Row = { id: string; auto_release: number };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "auto_release"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * ```sql
 * update columns set position = :position::integer where board_id = :board_id::text and id = :id::text returning id, position
 * ```
 */
export const setColumnPosition = reylo.defineSqliteQuery({
  sql: "update columns set position = :position::integer where board_id = :board_id::text and id = :id::text returning id, position\n",
  params: ["position","board_id","id"],
  cardinality: "maybeOne",
  text: "update columns set position = CAST(? AS INTEGER) where board_id = CAST(? AS TEXT) and id = CAST(? AS TEXT) returning id, position",
  order: ["position","board_id","id"],
  marks: [[35,36],[71,72],[96,97]],
  inputs: {"position":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["position","int"]],
  row: (v) => ({ "id": v[0], "position": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/set_column_position.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ position: number; board_id: string; id: string }, { id: string; position: number }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<setColumnPosition.Row> & {
  readonly source: string;
  readonly "~standard": setColumnPosition.StandardQuery;
};
export declare namespace setColumnPosition {
  type Params = { position: number; board_id: string; id: string };
  type Row = { id: string; position: number };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "position"; decode(value: string | number | bigint | Uint8Array): number }] } }
}

/**
 * Changes a board's stale threshold (FR5, FR19; OQ-16, OQ-36).
 *
 * ```sql
 * update boards set stale_threshold_minutes = :minutes::integer where id = :id::text
 * ```
 */
export const setStaleThreshold = reylo.defineSqliteQuery({
  sql: "-- Changes a board's stale threshold (FR5, FR19; OQ-16, OQ-36).\nupdate boards set stale_threshold_minutes = :minutes::integer where id = :id::text\n",
  params: ["minutes","id"],
  cardinality: "none",
  text: "-- Changes a board's stale threshold (FR5, FR19; OQ-16, OQ-36).\nupdate boards set stale_threshold_minutes = CAST(? AS INTEGER) where id = CAST(? AS TEXT)",
  order: ["minutes","id"],
  marks: [[113,114],[143,144]],
  inputs: {"minutes":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/boards/set_stale_threshold.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ minutes: number; id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
}>> & QueryColumns<setStaleThreshold.Row> & {
  readonly source: string;
  readonly "~standard": setStaleThreshold.StandardQuery;
};
export declare namespace setStaleThreshold {
  type Params = { minutes: number; id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["auto_release"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["inverse"] | readonly ["name"] | readonly ["next_number"] | readonly ["number"] | readonly ["position"] | readonly ["rank"] | readonly ["rev"] | readonly ["stale_threshold_minutes"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"] | readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "boards" | "claims" | "columns" | "links" | "reltypes" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"] | readonly ["board_id", "position"] | readonly ["name"]; table: "boards" | "columns" | "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * Archive or restore. Archiving sets rank to -1 (OQ-55); rev does not change, and a claim is kept.
 *
 * ```sql
 * update tickets set archived = :archived::integer, rank = case when :archived::integer = 1 then '-1' else rank end, updated = :now::text where id = :id::text
 * returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
 * ```
 */
export const setTicketArchived = reylo.defineSqliteQuery({
  sql: "-- Archive or restore. Archiving sets rank to -1 (OQ-55); rev does not change, and a claim is kept.\nupdate tickets set archived = :archived::integer, rank = case when :archived::integer = 1 then '-1' else rank end, updated = :now::text where id = :id::text\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated\n",
  params: ["archived","now","id"],
  cardinality: "maybeOne",
  text: "-- Archive or restore. Archiving sets rank to -1 (OQ-55); rev does not change, and a claim is kept.\nupdate tickets set archived = CAST(? AS INTEGER), rank = case when CAST(? AS INTEGER) = 1 then '-1' else rank end, updated = CAST(? AS TEXT) where id = CAST(? AS TEXT)\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated",
  order: ["archived","archived","now","id"],
  marks: [[135,136],[172,173],[230,231],[257,258]],
  inputs: {"archived":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["board_id","text"],["number","int"],["title","text"],["column_id","text"],["rank","text"],["archived","int"],["rev","int"],["created","text"],["updated","text"]],
  row: (v) => ({ "id": v[0], "board_id": v[1], "number": v[2], "title": v[3], "column_id": v[4], "rank": v[5], "archived": v[6], "rev": v[7], "created": v[8], "updated": v[9] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tickets/set_ticket_archived.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ archived: number; now: string; id: string }, { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
}>> & QueryColumns<setTicketArchived.Row> & {
  readonly source: string;
  readonly "~standard": setTicketArchived.StandardQuery;
};
export declare namespace setTicketArchived {
  type Params = { archived: number; now: string; id: string };
  type Row = { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "updated"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Replaces the description. Does not bump rev itself: SQLite cannot update two tables in one
 * statement, so the core pairs it with update_ticket_title or bump_ticket_rev, once.
 *
 * ```sql
 * update ticket_bodies set body = :body::text where ticket_id = :ticket_id::text
 * returning ticket_id, body
 * ```
 */
export const setTicketBody = reylo.defineSqliteQuery({
  sql: "-- Replaces the description. Does not bump rev itself: SQLite cannot update two tables in one\n-- statement, so the core pairs it with update_ticket_title or bump_ticket_rev, once.\nupdate ticket_bodies set body = :body::text where ticket_id = :ticket_id::text\nreturning ticket_id, body\n",
  params: ["body","ticket_id"],
  cardinality: "maybeOne",
  text: "-- Replaces the description. Does not bump rev itself: SQLite cannot update two tables in one\n-- statement, so the core pairs it with update_ticket_title or bump_ticket_rev, once.\nupdate ticket_bodies set body = CAST(? AS TEXT) where ticket_id = CAST(? AS TEXT)\nreturning ticket_id, body",
  order: ["body","ticket_id"],
  marks: [[217,218],[251,252]],
  inputs: {"body":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"ticket_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["ticket_id","text"],["body","text"]],
  row: (v) => ({ "ticket_id": v[0], "body": v[1] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/bodies/set_ticket_body.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ body: string; ticket_id: string }, { ticket_id: string; body: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["body"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "ticket_bodies" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "ticket_bodies" };
}>> & QueryColumns<setTicketBody.Row> & {
  readonly source: string;
  readonly "~standard": setTicketBody.StandardQuery;
};
export declare namespace setTicketBody {
  type Params = { body: string; ticket_id: string };
  type Row = { ticket_id: string; body: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["body"] | readonly ["rowid"] | readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["body"] | readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["ticket_id"]; table: "ticket_bodies" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "ticket_bodies" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "ticket_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "body"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * Step 1 of making room for a column or closing a gap: moves every column at or after
 * from_position to a negative position (-(position + delta) - 1). Positions are unique per board,
 * and SQLite checks that row by row, so a column can't shift straight onto another's position.
 *
 * ```sql
 * update columns set position = -(position + :delta::integer) - 1
 * where board_id = :board_id::text and position >= :from_position::integer
 * ```
 */
export const shiftColumnsPark = reylo.defineSqliteQuery({
  sql: "-- Step 1 of making room for a column or closing a gap: moves every column at or after\n-- from_position to a negative position (-(position + delta) - 1). Positions are unique per board,\n-- and SQLite checks that row by row, so a column can't shift straight onto another's position.\nupdate columns set position = -(position + :delta::integer) - 1\nwhere board_id = :board_id::text and position >= :from_position::integer\n",
  params: ["delta","board_id","from_position"],
  cardinality: "none",
  text: "-- Step 1 of making room for a column or closing a gap: moves every column at or after\n-- from_position to a negative position (-(position + delta) - 1). Positions are unique per board,\n-- and SQLite checks that row by row, so a column can't shift straight onto another's position.\nupdate columns set position = -(position + CAST(? AS INTEGER)) - 1\nwhere board_id = CAST(? AS TEXT) and position >= CAST(? AS INTEGER)",
  order: ["delta","board_id","from_position"],
  marks: [[330,331],[371,372],[403,404]],
  inputs: {"delta":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false},"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"from_position":{"type":{"kind":"integer","bits":64},"kind":"int","cast":"integer","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/shift_columns_park.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ delta: number; board_id: string; from_position: number }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<shiftColumnsPark.Row> & {
  readonly source: string;
  readonly "~standard": shiftColumnsPark.StandardQuery;
};
export declare namespace shiftColumnsPark {
  type Params = { delta: number; board_id: string; from_position: number };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * Step 2: brings the parked columns back to their final positions: -position - 1.
 *
 * ```sql
 * update columns set position = -position - 1
 * where board_id = :board_id::text and position < 0
 * ```
 */
export const shiftColumnsSettle = reylo.defineSqliteQuery({
  sql: "-- Step 2: brings the parked columns back to their final positions: -position - 1.\nupdate columns set position = -position - 1\nwhere board_id = :board_id::text and position < 0\n",
  params: ["board_id"],
  cardinality: "none",
  text: "-- Step 2: brings the parked columns back to their final positions: -position - 1.\nupdate columns set position = -position - 1\nwhere board_id = CAST(? AS TEXT) and position < 0",
  order: ["board_id"],
  marks: [[149,150]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/columns/shift_columns_settle.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
}>> & QueryColumns<shiftColumnsSettle.Row> & {
  readonly source: string;
  readonly "~standard": shiftColumnsSettle.StandardQuery;
};
export declare namespace shiftColumnsSettle {
  type Params = { board_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["board_id", "id"] | readonly ["board_id", "position"] | readonly ["id"] | readonly ["name"] | readonly ["position"] | readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["auto_release"] | readonly ["board_id"] | readonly ["id"] | readonly ["name"] | readonly ["position"]; table: "columns" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["board_id", "id"]; table: "columns" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "columns" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "position"]; table: "columns" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * ```sql
 * select exists (select 1 from tags where board_id = :board_id::text and tag = :tag::text) as present
 * ```
 */
export const tagExists = reylo.defineSqliteQuery({
  sql: "select exists (select 1 from tags where board_id = :board_id::text and tag = :tag::text) as present\n",
  params: ["board_id","tag"],
  cardinality: "one",
  readOnly: true,
  text: "select exists (select 1 from tags where board_id = CAST(? AS TEXT) and tag = CAST(? AS TEXT)) as present",
  order: ["board_id","tag"],
  marks: [[56,57],[82,83]],
  inputs: {"board_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"tag":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["present","bool"]],
  row: (v) => ({ "present": v[0] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {},
  source: "src/queries/tags/tag_exists.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ board_id: string; tag: string }, { present: boolean }, "one", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<tagExists.Row> & {
  readonly source: string;
  readonly "~standard": tagExists.StandardQuery;
};
export declare namespace tagExists {
  type Params = { board_id: string; tag: string };
  type Row = { present: boolean };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "present"; decode(value: string | number | bigint | Uint8Array): boolean }] } }
}

/**
 * Changes the title and bumps rev. When a title and a body change together, the core calls this
 * once and set_ticket_body without bump_ticket_rev, so rev goes up by exactly one (FR12).
 *
 * ```sql
 * update tickets set title = :title::text, rev = rev + 1, updated = :now::text
 * where id = :id::text
 * returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
 * ```
 */
export const updateTicketTitle = reylo.defineSqliteQuery({
  sql: "-- Changes the title and bumps rev. When a title and a body change together, the core calls this\n-- once and set_ticket_body without bump_ticket_rev, so rev goes up by exactly one (FR12).\nupdate tickets set title = :title::text, rev = rev + 1, updated = :now::text\nwhere id = :id::text\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated\n",
  params: ["title","now","id"],
  cardinality: "maybeOne",
  text: "-- Changes the title and bumps rev. When a title and a body change together, the core calls this\n-- once and set_ticket_body without bump_ticket_rev, so rev goes up by exactly one (FR12).\nupdate tickets set title = CAST(? AS TEXT), rev = rev + 1, updated = CAST(? AS TEXT)\nwhere id = CAST(? AS TEXT)\nreturning id, board_id, number, title, column_id, rank, archived, rev, created, updated",
  order: ["title","now","id"],
  marks: [[220,221],[262,263],[289,290]],
  inputs: {"title":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"now":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","cast":"text","nullable":false}},
  columns: [["id","text"],["board_id","text"],["number","int"],["title","text"],["column_id","text"],["rank","text"],["archived","int"],["rev","int"],["created","text"],["updated","text"]],
  row: (v) => ({ "id": v[0], "board_id": v[1], "number": v[2], "title": v[3], "column_id": v[4], "rank": v[5], "archived": v[6], "rev": v[7], "created": v[8], "updated": v[9] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "src/queries/tickets/update_ticket_title.sql",
  sqlcommenter: true,
  checks: reylo.checks,
  drivers: [reylo.effectSqliteDriver, reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.bunSqliteDriver, reylo.d1Driver],
}) as Query<{ title: string; now: string; id: string }, { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string }, "maybeOne", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
}>> & QueryColumns<updateTicketTitle.Row> & {
  readonly source: string;
  readonly "~standard": updateTicketTitle.StandardQuery;
};
export declare namespace updateTicketTitle {
  type Params = { title: string; now: string; id: string };
  type Row = { id: string; board_id: string; number: number; title: string; column_id: string; rank: string; archived: number; rev: number; created: string; updated: string };
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["board_id", "number"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["from_id", "type", "to_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["rowid"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_DATATYPE": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["archived"] | readonly ["board_id"] | readonly ["body"] | readonly ["claimed_at"] | readonly ["column_id"] | readonly ["created"] | readonly ["from_id"] | readonly ["holder"] | readonly ["id"] | readonly ["number"] | readonly ["rank"] | readonly ["rev"] | readonly ["tag"] | readonly ["ticket_id"] | readonly ["title"] | readonly ["to_id"] | readonly ["type"] | readonly ["updated"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["from_id", "type", "to_id"] | readonly ["id"] | readonly ["ticket_id"] | readonly ["ticket_id", "tag"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "claims" | "links" | "tags" | "ticket_bodies" | "tickets" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["board_id", "number"]; table: "tickets" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "board_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "number"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "title"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "column_id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "rank"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "archived"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "rev"; decode(value: string | number | bigint | Uint8Array): number }, { readonly name: "created"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "updated"; decode(value: string | number | bigint | Uint8Array): string }] } }
}
