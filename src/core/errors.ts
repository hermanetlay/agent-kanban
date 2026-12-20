import { Schema } from "effect";

// Stable codes and exit codes are in RFC-0004 section 5 and errors.md.

const BoardRef = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});

const TaggedTicket = Schema.Struct({
  ticket: Schema.String,
  holder: Schema.String,
});

// ---------------------------------------------------------------------------
// Input, 2 to 9
// ---------------------------------------------------------------------------

/** A bad argument, failed Schema, or unparseable input (exit 2). */
export class InvalidInput extends Schema.TaggedError<InvalidInput>()(
  "InvalidInput",
  {
    message: Schema.String,
    line: Schema.optional(Schema.Number),
    path: Schema.optional(Schema.String),
  },
) {
  static readonly code = "invalid_input" as const;
  static readonly exit = 2;
  readonly code = InvalidInput.code;
}

/** Several boards exist and none was given (exit 3). */
export class BoardRequired extends Schema.TaggedError<BoardRequired>()(
  "BoardRequired",
  { boards: Schema.Array(BoardRef) },
) {
  static readonly code = "board_required" as const;
  static readonly exit = 3;
  readonly code = BoardRequired.code;
  get message() {
    const list = this.boards.map((b) => `${b.id} (${b.name})`).join(", ");
    return `Several boards exist; pass --board with one of: ${list || "none"}.`;
  }
}

/** A board name is already in use (exit 4). */
export class BoardExists extends Schema.TaggedError<BoardExists>()(
  "BoardExists",
  { board_id: Schema.String },
) {
  static readonly code = "board_exists" as const;
  static readonly exit = 4;
  readonly code = BoardExists.code;
  get message() {
    return `A board using this name already exists (${this.board_id}). Rename the existing board or use another name.`;
  }
}

/** A command that asks first ran without a terminal and without --yes (exit 5). */
export class ConfirmationRequired extends Schema.TaggedError<ConfirmationRequired>()(
  "ConfirmationRequired",
  { command: Schema.String },
) {
  static readonly code = "confirmation_required" as const;
  static readonly exit = 5;
  readonly code = ConfirmationRequired.code;
  get message() {
    return `The command "${this.command}" needs confirmation; run it with --yes when not on a terminal.`;
  }
}

/** Adding or renaming a column to a name or ID in use (exit 6). */
export class ColumnExists extends Schema.TaggedError<ColumnExists>()(
  "ColumnExists",
  { column: Schema.String },
) {
  static readonly code = "column_exists" as const;
  static readonly exit = 6;
  readonly code = ColumnExists.code;
  get message() {
    return `A column named "${this.column}" already exists on this board.`;
  }
}

/** Retired 2026-12-20: nothing raises this code. Exit code 7 stays reserved (errors.md). */
export class TagExists extends Schema.TaggedError<TagExists>()("TagExists", {
  tag: Schema.String,
}) {
  static readonly code = "tag_exists" as const;
  static readonly exit = 7;
  readonly code = TagExists.code;
  get message() {
    return `The tag "${this.tag}" already exists on this board.`;
  }
}

/** A destination file would be overwritten and --force wasn't given (exit 8). */
export class FileExists extends Schema.TaggedError<FileExists>()("FileExists", {
  path: Schema.String,
}) {
  static readonly code = "file_exists" as const;
  static readonly exit = 8;
  readonly code = FileExists.code;
  get message() {
    return `The file ${this.path} already exists; pass --force to overwrite it.`;
  }
}

/** A command is reserved but not built yet (exit 9). */
export class NotAvailable extends Schema.TaggedError<NotAvailable>()(
  "NotAvailable",
  { command: Schema.String },
) {
  static readonly code = "not_available" as const;
  static readonly exit = 9;
  readonly code = NotAvailable.code;
  get message() {
    return `The command "${this.command}" is not available in this version.`;
  }
}

// ---------------------------------------------------------------------------
// Not found, 10 to 19
// ---------------------------------------------------------------------------

/** Unknown board ID (exit 10). */
export class BoardNotFound extends Schema.TaggedError<BoardNotFound>()(
  "BoardNotFound",
  { boards: Schema.Array(BoardRef) },
) {
  static readonly code = "board_not_found" as const;
  static readonly exit = 10;
  readonly code = BoardNotFound.code;
  get message() {
    if (this.boards.length === 0)
      return "No boards exist in this store. Create one with: kb board create <name>.";
    const list = this.boards.map((b) => `${b.id} (${b.name})`).join(", ");
    return `Board not found. Known boards: ${list}. Create a new one with: kb board create <name>.`;
  }
}

/** Unknown ticket ID (exit 11). */
export class TicketNotFound extends Schema.TaggedError<TicketNotFound>()(
  "TicketNotFound",
  { id: Schema.String },
) {
  static readonly code = "ticket_not_found" as const;
  static readonly exit = 11;
  readonly code = TicketNotFound.code;
  get message() {
    return `Ticket ${this.id} was not found.`;
  }
}

/** Unknown column on a board (exit 12). */
export class ColumnNotFound extends Schema.TaggedError<ColumnNotFound>()(
  "ColumnNotFound",
  { column: Schema.String },
) {
  static readonly code = "column_not_found" as const;
  static readonly exit = 12;
  readonly code = ColumnNotFound.code;
  get message() {
    return `Column "${this.column}" was not found on this board.`;
  }
}

/** Unknown relationship type on link, unlink or remove (exit 13). */
export class ReltypeNotFound extends Schema.TaggedError<ReltypeNotFound>()(
  "ReltypeNotFound",
  { type: Schema.String },
) {
  static readonly code = "reltype_not_found" as const;
  static readonly exit = 13;
  readonly code = ReltypeNotFound.code;
  get message() {
    return `Relationship type "${this.type}" was not found on this board.`;
  }
}

/** Unknown tag on delete (exit 14). */
export class TagNotFound extends Schema.TaggedError<TagNotFound>()(
  "TagNotFound",
  { tag: Schema.String },
) {
  static readonly code = "tag_not_found" as const;
  static readonly exit = 14;
  readonly code = TagNotFound.code;
  get message() {
    return `The tag "${this.tag}" was not found on this board.`;
  }
}

/** Unlinking a link that doesn't exist (exit 15). */
export class LinkNotFound extends Schema.TaggedError<LinkNotFound>()(
  "LinkNotFound",
  {
    from: Schema.optional(Schema.String),
    type: Schema.optional(Schema.String),
    to: Schema.optional(Schema.String),
  },
) {
  static readonly code = "link_not_found" as const;
  static readonly exit = 15;
  readonly code = LinkNotFound.code;
  get message() {
    const parts = [this.from, this.type, this.to].filter(Boolean).join(" ");
    return parts
      ? `The link (${parts}) was not found.`
      : "The link was not found.";
  }
}

// ---------------------------------------------------------------------------
// Conflicts, 20 to 29
// ---------------------------------------------------------------------------

/** The ticket is claimed by another holder (exit 20). */
export class AlreadyClaimed extends Schema.TaggedError<AlreadyClaimed>()(
  "AlreadyClaimed",
  {
    holder: Schema.String,
    claimed_at: Schema.String,
    stale: Schema.Boolean,
  },
) {
  static readonly code = "already_claimed" as const;
  static readonly exit = 20;
  readonly code = AlreadyClaimed.code;
  get message() {
    const state = this.stale ? " (stale)" : "";
    return `The ticket is claimed by ${this.holder} since ${this.claimed_at}${state}. Ask the holder to release it, or use force-release.`;
  }
}

/** Release by someone other than the holder, without force (exit 21). */
export class NotClaimHolder extends Schema.TaggedError<NotClaimHolder>()(
  "NotClaimHolder",
  { holder: Schema.String },
) {
  static readonly code = "not_claim_holder" as const;
  static readonly exit = 21;
  readonly code = NotClaimHolder.code;
  get message() {
    return `The ticket is held by ${this.holder}; pass --force to release it.`;
  }
}

/** A blocking link would create a cycle (exit 22). */
export class CycleDetected extends Schema.TaggedError<CycleDetected>()(
  "CycleDetected",
  { path: Schema.Array(Schema.String) },
) {
  static readonly code = "cycle_detected" as const;
  static readonly exit = 22;
  readonly code = CycleDetected.code;
  get message() {
    return `That link would create a blocking cycle: ${this.path.join(" -> ")}.`;
  }
}

/** A tag delete would remove a tag from a claimed ticket (exit 23). */
export class TagInUse extends Schema.TaggedError<TagInUse>()("TagInUse", {
  tickets: Schema.Array(TaggedTicket),
}) {
  static readonly code = "tag_in_use" as const;
  static readonly exit = 23;
  readonly code = TagInUse.code;
  get message() {
    const list = this.tickets
      .map((t) => `${t.ticket} (${t.holder})`)
      .join(", ");
    return `Deleting the tag would change claimed tickets: ${list}. Release them first, then delete the tag.`;
  }
}

/** Markdown import with an out-of-date rev (exit 24). */
export class TicketChanged extends Schema.TaggedError<TicketChanged>()(
  "TicketChanged",
  {
    expected_rev: Schema.Number,
    current_rev: Schema.Number,
  },
) {
  static readonly code = "ticket_changed" as const;
  static readonly exit = 24;
  readonly code = TicketChanged.code;
  get message() {
    return `The ticket changed since revision ${this.expected_rev} (now revision ${this.current_rev}). Export it again, or pass --force.`;
  }
}

/** Removing a column that holds tickets, without move_to (exit 25). */
export class ColumnNotEmpty extends Schema.TaggedError<ColumnNotEmpty>()(
  "ColumnNotEmpty",
  { column: Schema.String },
) {
  static readonly code = "column_not_empty" as const;
  static readonly exit = 25;
  readonly code = ColumnNotEmpty.code;
  get message() {
    return `Column "${this.column}" still holds tickets; pass move_to to move them first.`;
  }
}

/** Removing a relationship type that links still use (exit 26). */
export class ReltypeInUse extends Schema.TaggedError<ReltypeInUse>()(
  "ReltypeInUse",
  { id: Schema.String },
) {
  static readonly code = "reltype_in_use" as const;
  static readonly exit = 26;
  readonly code = ReltypeInUse.code;
  get message() {
    return `Relationship type "${this.id}" is still used by links and cannot be removed.`;
  }
}

/** Releasing a ticket nobody holds (exit 27). */
export class NotClaimed extends Schema.TaggedError<NotClaimed>()("NotClaimed", {
  id: Schema.String,
}) {
  static readonly code = "not_claimed" as const;
  static readonly exit = 27;
  readonly code = NotClaimed.code;
  get message() {
    return `Ticket ${this.id} is not claimed by anyone.`;
  }
}

// ---------------------------------------------------------------------------
// Store and schema, 30 to 39
// ---------------------------------------------------------------------------

/** The stored schema version is lower than the app expects (exit 30). */
export class SchemaOutdated extends Schema.TaggedError<SchemaOutdated>()(
  "SchemaOutdated",
  {
    stored: Schema.Number,
    expected: Schema.Number,
  },
) {
  static readonly code = "schema_outdated" as const;
  static readonly exit = 30;
  readonly code = SchemaOutdated.code;
  get message() {
    return `Database schema version ${this.stored} is older than the version ${this.expected} this app expects. Run kb migrate.`;
  }
}

/** The stored schema version is higher than the app expects (exit 31). */
export class SchemaTooNew extends Schema.TaggedError<SchemaTooNew>()(
  "SchemaTooNew",
  {
    stored: Schema.Number,
    expected: Schema.Number,
  },
) {
  static readonly code = "schema_too_new" as const;
  static readonly exit = 31;
  readonly code = SchemaTooNew.code;
  get message() {
    return `Database schema version ${this.stored} is newer than the version ${this.expected} this app expects. Update the app.`;
  }
}

/** The writer lock was busy for more than 2 s (exit 32). */
export class DbBusy extends Schema.TaggedError<DbBusy>()("DbBusy", {}) {
  static readonly code = "db_busy" as const;
  static readonly exit = 32;
  readonly code = DbBusy.code;
  get message() {
    return "The database is busy; try the request again.";
  }
}

/** SQLite reports a malformed file or not a database (exit 33). */
export class DbCorrupt extends Schema.TaggedError<DbCorrupt>()(
  "DbCorrupt",
  {},
) {
  static readonly code = "db_corrupt" as const;
  static readonly exit = 33;
  readonly code = DbCorrupt.code;
  get message() {
    return "The database file is malformed or is not a SQLite database.";
  }
}

/** The SQLite library is missing, too old, or not the pinned version (exit 34). */
export class SqliteUnsupported extends Schema.TaggedError<SqliteUnsupported>()(
  "SqliteUnsupported",
  {
    found: Schema.String,
    required: Schema.String,
  },
) {
  static readonly code = "sqlite_unsupported" as const;
  static readonly exit = 34;
  readonly code = SqliteUnsupported.code;
  get message() {
    return `SQLite library ${this.found} is not supported; version ${this.required} is required.`;
  }
}

// ---------------------------------------------------------------------------
// Remote access, 40 to 49
// ---------------------------------------------------------------------------

/** The server can't be reached or times out (exit 40). */
export class RemoteUnreachable extends Schema.TaggedError<RemoteUnreachable>()(
  "RemoteUnreachable",
  { url: Schema.String },
) {
  static readonly code = "remote_unreachable" as const;
  static readonly exit = 40;
  readonly code = RemoteUnreachable.code;
  get message() {
    return `The server at ${this.url} could not be reached.`;
  }
}

/** Server and client disagree on the operation group (exit 41). */
export class RemoteIncompatible extends Schema.TaggedError<RemoteIncompatible>()(
  "RemoteIncompatible",
  {
    versions: Schema.Struct({
      client: Schema.String,
      server: Schema.String,
    }),
  },
) {
  static readonly code = "remote_incompatible" as const;
  static readonly exit = 41;
  readonly code = RemoteIncompatible.code;
  get message() {
    return `The server speaks version ${this.versions.server}, but this client speaks ${this.versions.client}.`;
  }
}

/** A local-only command was run with --remote (exit 42). */
export class RemoteUnsupported extends Schema.TaggedError<RemoteUnsupported>()(
  "RemoteUnsupported",
  { command: Schema.String },
) {
  static readonly code = "remote_unsupported" as const;
  static readonly exit = 42;
  readonly code = RemoteUnsupported.code;
  get message() {
    return `The command "${this.command}" is local only and cannot be run with --remote.`;
  }
}

/** The holder isn't the caller's Tailscale identity or identity/name (exit 43). */
export class HolderMismatch extends Schema.TaggedError<HolderMismatch>()(
  "HolderMismatch",
  { identity: Schema.String },
) {
  static readonly code = "holder_mismatch" as const;
  static readonly exit = 43;
  readonly code = HolderMismatch.code;
  get message() {
    return `The holder must be ${this.identity} or start with ${this.identity}/.`;
  }
}

// ---------------------------------------------------------------------------
// Backup and restore, 50 to 59
// ---------------------------------------------------------------------------

/** The destination can't be written or the backup copy failed (exit 50). */
export class BackupFailed extends Schema.TaggedError<BackupFailed>()(
  "BackupFailed",
  { path: Schema.String },
) {
  static readonly code = "backup_failed" as const;
  static readonly exit = 50;
  readonly code = BackupFailed.code;
  get message() {
    return `The backup to ${this.path} failed; nothing was left behind.`;
  }
}

/** The file isn't a valid database or the restore copy failed (exit 51). */
export class RestoreFailed extends Schema.TaggedError<RestoreFailed>()(
  "RestoreFailed",
  { path: Schema.String },
) {
  static readonly code = "restore_failed" as const;
  static readonly exit = 51;
  readonly code = RestoreFailed.code;
  get message() {
    return `The restore from ${this.path} failed; nothing was changed.`;
  }
}

const errorClasses = [
  InvalidInput,
  BoardRequired,
  BoardExists,
  ConfirmationRequired,
  ColumnExists,
  TagExists,
  FileExists,
  NotAvailable,
  BoardNotFound,
  TicketNotFound,
  ColumnNotFound,
  ReltypeNotFound,
  TagNotFound,
  LinkNotFound,
  AlreadyClaimed,
  NotClaimHolder,
  CycleDetected,
  TagInUse,
  TicketChanged,
  ColumnNotEmpty,
  ReltypeInUse,
  NotClaimed,
  SchemaOutdated,
  SchemaTooNew,
  DbBusy,
  DbCorrupt,
  SqliteUnsupported,
  RemoteUnreachable,
  RemoteIncompatible,
  RemoteUnsupported,
  HolderMismatch,
  BackupFailed,
  RestoreFailed,
] as const;

export interface ErrorTableEntry {
  readonly exit: number;
  readonly tag: string;
}

/** Every stable code mapped to its exit code and error tag (RFC-0004 §5). */
export const errorTable: Record<string, ErrorTableEntry> = {
  unexpected: { exit: 1, tag: "Unexpected" },
  ...Object.fromEntries(
    errorClasses.map((C) => [C.code, { exit: C.exit, tag: C.name }]),
  ),
};
