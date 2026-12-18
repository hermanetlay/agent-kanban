import { join, resolve } from "node:path";

// Where the pinned SQLite for development lives (.dev/lib, gitignored).
export const sqliteLibPath = (): string =>
  join(
    resolve(import.meta.dir, ".."),
    ".dev/lib",
    process.platform === "darwin" ? "libsqlite3.dylib" : "libsqlite3.so",
  );
