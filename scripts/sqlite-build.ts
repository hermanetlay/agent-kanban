// Builds the pinned SQLite (RFC-0002 §7) into .dev/lib for development and CI.
// Downloads the amalgamation named in sqlite.version, checks its SHA3-256, and
// compiles it with SQLITE_DQS=0 and extension loading off. Needs a C compiler and unzip.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { sqliteLibPath } from "./sqlite-lib.ts";

if (process.platform !== "darwin") {
  console.log(
    "sqlite:build skipped: Bun ignores setCustomSQLite off macOS and uses its built-in SQLite (RFC-0002 §7)",
  );
  process.exit(0);
}

const root = resolve(import.meta.dir, "..");
const pin = Object.fromEntries(
  readFileSync(join(root, "sqlite.version"), "utf8")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => l.split("=") as [string, string]),
);
const { version, file, sha3_256 } = pin;
if (!version || !file || !sha3_256)
  throw new Error("sqlite.version needs version, file and sha3_256");
const out = sqliteLibPath();
const stamp = `${out}.stamp`;

if (
  existsSync(out) &&
  existsSync(stamp) &&
  readFileSync(stamp, "utf8").trim() === `${version} ${sha3_256}`
) {
  console.log(`sqlite ${version} already built: ${out}`);
  process.exit(0);
}

const work = join(root, ".dev/sqlite-src");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(join(root, ".dev/lib"), { recursive: true });

const res = await fetch(`https://sqlite.org/${file}`);
if (!res.ok)
  throw new Error(`download failed: ${res.status} ${res.statusText}`);
const bytes = new Uint8Array(await res.arrayBuffer());
const hash = new Bun.CryptoHasher("sha3-256").update(bytes).digest("hex");
if (hash !== sha3_256)
  throw new Error(
    `SHA3-256 mismatch for ${file}: expected ${sha3_256}, got ${hash}`,
  );
writeFileSync(join(work, "src.zip"), bytes);

const run = (cmd: string[], cwd: string) => {
  const p = Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" });
  if (p.exitCode !== 0) throw new Error(`failed: ${cmd.join(" ")}`);
};
run(["unzip", "-q", "-o", "src.zip"], work);
const dir = join(work, (file.split("/").pop() ?? "").replace(".zip", ""));
const shared =
  process.platform === "darwin" ? ["-dynamiclib"] : ["-shared", "-fPIC"];
run(
  [
    "cc",
    "-O2",
    ...shared,
    "-DSQLITE_DQS=0",
    "-DSQLITE_OMIT_LOAD_EXTENSION",
    "sqlite3.c",
    "-o",
    out,
    ...(process.platform === "darwin" ? [] : ["-lm", "-ldl", "-lpthread"]),
  ],
  dir,
);
writeFileSync(stamp, `${version} ${sha3_256}\n`);
console.log(`built sqlite ${version}: ${out}`);
