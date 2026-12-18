// Loads the pinned SQLite before any test opens a database (RFC-0002 §7).
// setCustomSQLite only works before SQLite is first loaded.
import { Database } from "bun:sqlite";
import { sqliteLibPath } from "../scripts/sqlite-lib.ts";

// macOS only: Bun links SQLite statically on Linux and ignores the call there.
if (process.platform === "darwin")
  Database.setCustomSQLite(process.env.KB_SQLITE_LIB ?? sqliteLibPath());
