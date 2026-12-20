-- 0001_init: the first schema (RFC-0002 section 3).
-- Plain SQL, one statement per semicolon: the loader splits this file on semicolons,
-- so no trigger bodies and no semicolons inside comments or strings.

CREATE TABLE boards (
  id TEXT PRIMARY KEY,                     -- board ID, for example LPF1
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- unique ignoring case
  created TEXT NOT NULL,
  next_number INTEGER NOT NULL DEFAULT 0,  -- last issued ticket number
  stale_threshold_minutes INTEGER NOT NULL DEFAULT 30
) STRICT;

CREATE TABLE columns (
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  id TEXT NOT NULL,                        -- stable kebab-case
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  auto_release INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (board_id, id)
) STRICT;

CREATE TABLE reltypes (
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  id TEXT NOT NULL,                        -- stable kebab-case
  name TEXT NOT NULL,
  inverse TEXT NOT NULL,                   -- equal to id when symmetric
  blocking INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (board_id, id)
) STRICT;

CREATE TABLE tickets (
  id TEXT PRIMARY KEY,                     -- board ID, a dash, then the number
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  column_id TEXT NOT NULL,
  rank TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  UNIQUE (board_id, number),
  FOREIGN KEY (board_id, column_id) REFERENCES columns(board_id, id)
) STRICT;

CREATE TABLE ticket_bodies (
  ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE TABLE tags (
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (ticket_id, tag)
) STRICT;

CREATE TABLE links (
  from_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                      -- canonical reltype id
  to_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  PRIMARY KEY (from_id, type, to_id)
) STRICT;

CREATE TABLE claims (
  ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  holder TEXT NOT NULL,
  claimed_at TEXT NOT NULL
) STRICT;

CREATE TABLE claim_log (                   -- append-only, no foreign key
  id INTEGER PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  action TEXT NOT NULL,                    -- claim, re-claim, release, force-release, auto-release
  holder TEXT NOT NULL,
  performed_by TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;

CREATE TABLE board_id_counters (           -- one row per set of initials, never deleted
  prefix TEXT PRIMARY KEY,                 -- for example LPF
  last_number INTEGER NOT NULL             -- last number issued for this prefix
) STRICT;

CREATE UNIQUE INDEX columns_board_position ON columns (board_id, position);
CREATE INDEX tickets_board_column_rank ON tickets (board_id, column_id, rank, id);
CREATE INDEX tags_board_tag ON tags (board_id, tag);
CREATE INDEX links_to ON links (to_id);
CREATE INDEX claim_log_ticket ON claim_log (ticket_id, id);

PRAGMA user_version = 1;
