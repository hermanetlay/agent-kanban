import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EMBEDDED_SQLITE_NAME,
  extractEmbeddedSqlite,
} from "../../src/core/embedded-sqlite.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kb-embed-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const embedded = (bytes: Uint8Array, name = EMBEDDED_SQLITE_NAME) => ({
  name,
  arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer,
});

test("writes the embedded library to a version-and-hash named file", async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const path = await extractEmbeddedSqlite({
    files: [embedded(bytes)],
    dir: join(dir, "cache"),
    version: "3.55.0",
  });
  expect(path).toMatch(/libsqlite3-3\.55\.0-[0-9a-f]{16}\.dylib$/);
  expect(new Uint8Array(readFileSync(path as string))).toEqual(bytes);
});

test("returns undefined when the executable carries no library", async () => {
  const path = await extractEmbeddedSqlite({
    files: [embedded(new Uint8Array([1]), "other.bin")],
    dir,
    version: "3.55.0",
  });
  expect(path).toBeUndefined();
});

test("reuses a file already extracted and leaves no temporary file", async () => {
  const opts = {
    files: [embedded(new Uint8Array([9, 9, 9]))],
    dir,
    version: "3.55.0",
  };
  const first = await extractEmbeddedSqlite(opts);
  const mtime = statSync(first as string).mtimeMs;
  await Bun.sleep(15);
  const second = await extractEmbeddedSqlite(opts);
  expect(second).toBe(first as string);
  expect(statSync(second as string).mtimeMs).toBe(mtime);
  expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
});

test("different bytes get a different path, so a rebuilt library is not stale", async () => {
  const a = await extractEmbeddedSqlite({
    files: [embedded(new Uint8Array([1]))],
    dir,
    version: "3.55.0",
  });
  const b = await extractEmbeddedSqlite({
    files: [embedded(new Uint8Array([2]))],
    dir,
    version: "3.55.0",
  });
  expect(a).not.toBe(b as string);
});

test("concurrent extractions all end with one complete file", async () => {
  const bytes = new Uint8Array(200_000).fill(7);
  const paths = await Promise.all(
    Array.from({ length: 6 }, () =>
      extractEmbeddedSqlite({
        files: [embedded(bytes)],
        dir,
        version: "3.55.0",
      }),
    ),
  );
  expect(new Set(paths).size).toBe(1);
  expect(readFileSync(paths[0] as string).length).toBe(bytes.length);
  writeFileSync(join(dir, "marker"), "");
  expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
});
