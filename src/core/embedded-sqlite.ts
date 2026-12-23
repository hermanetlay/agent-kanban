import {
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Name the release build gives the embedded library (scripts/build.ts, --asset-naming). */
export const EMBEDDED_SQLITE_NAME = "libsqlite3.dylib";

export interface EmbeddedFile {
  readonly name?: string;
  readonly arrayBuffer: () => Promise<ArrayBuffer>;
}

/** KB_CACHE_DIR, else ~/Library/Caches/kb (the compiled executable is macOS only). */
export const cacheDir = (): string =>
  process.env.KB_CACHE_DIR || join(homedir(), "Library", "Caches", "kb");

/**
 * Writes the embedded SQLite library to a real file and returns its path, or
 * undefined when the executable does not carry one. Bun's setCustomSQLite needs
 * a path on disk; the bytes inside the executable are not one.
 *
 * The file name holds the pinned version and a hash of the bytes, so a rebuilt
 * library never reuses an old copy. A file already there with the same size is
 * reused. A new file is written under a temporary name and renamed into place,
 * so two kb processes starting together never load a half-written library.
 */
export const extractEmbeddedSqlite = async (opts: {
  readonly files: ReadonlyArray<EmbeddedFile>;
  readonly dir: string;
  readonly version: string;
}): Promise<string | undefined> => {
  const file = opts.files.find((f) => f.name === EMBEDDED_SQLITE_NAME);
  if (file === undefined) return undefined;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = new Bun.CryptoHasher("sha256")
    .update(bytes)
    .digest("hex")
    .slice(0, 16);
  const dest = join(opts.dir, `libsqlite3-${opts.version}-${digest}.dylib`);
  try {
    if (statSync(dest).size === bytes.length) return dest;
  } catch {
    // not extracted yet
  }
  mkdirSync(opts.dir, { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, bytes, { mode: 0o755 });
    renameSync(tmp, dest);
  } finally {
    rmSync(tmp, { force: true });
  }
  return dest;
};
