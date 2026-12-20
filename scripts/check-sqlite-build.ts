// TC-REL-001: `sqlite:build` checks the hash and builds with the right options. Run on macOS
// (the script skips elsewhere). Copies the build script and sqlite.version into a temp project
// so the library lands in its .dev/lib. Skips without a C compiler or network access.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpDirTracked } from "../test/support/tmp.ts";

const root = resolve(import.meta.dir, "..");

const project = (version: string) => {
  const dir = tmpDirTracked("kb-sqlite-build-");
  mkdirSync(join(dir, "scripts"));
  for (const f of ["sqlite-build.ts", "sqlite-lib.ts"])
    cpSync(join(root, "scripts", f), join(dir, "scripts", f));
  writeFileSync(join(dir, "sqlite.version"), version);
  return dir;
};

const lib = (dir: string) => join(dir, ".dev/lib/libsqlite3.dylib");

if (import.meta.main) {
  if (process.platform !== "darwin") {
    console.log("skipped: sqlite:build only runs on macOS");
    process.exit(0);
  }
  const cc = Bun.spawnSync(["cc", "--version"]);
  const net = await fetch("https://sqlite.org", { method: "HEAD" }).then(
    (r) => r.ok,
    () => false,
  );
  if (cc.exitCode !== 0 || !net) {
    console.log("skipped: needs a C compiler and network access");
    process.exit(0);
  }
  const problems: string[] = [];
  const pinned = readFileSync(join(root, "sqlite.version"), "utf8");

  const good = project(pinned);
  const g = Bun.spawnSync(
    ["bun", "run", join(good, "scripts/sqlite-build.ts")],
    { cwd: good },
  );
  if (g.exitCode !== 0 || !existsSync(lib(good)))
    problems.push("the build did not produce a library");
  else {
    const probe = Bun.spawnSync(
      [
        "bun",
        "-e",
        `import {Database} from "bun:sqlite"; Database.setCustomSQLite(${JSON.stringify(lib(good))}); const d=new Database(":memory:"); console.log(JSON.stringify(d.query("pragma compile_options").all().map(r=>r.compile_options)))`,
      ],
      { cwd: good },
    );
    const opts = probe.stdout.toString();
    if (!opts.includes("DQS=0")) problems.push("compile options lack DQS=0");
    if (opts.includes("ENABLE_LOAD_EXTENSION"))
      problems.push("extension loading is enabled");
  }

  const bad = project(
    pinned.replace(/sha3_256=.*/, `sha3_256=${"0".repeat(64)}`),
  );
  const b = Bun.spawnSync(
    ["bun", "run", join(bad, "scripts/sqlite-build.ts")],
    { cwd: bad },
  );
  if (b.exitCode === 0) problems.push("a tampered hash did not fail the build");
  if (existsSync(lib(bad)))
    problems.push("a tampered hash still built a library");

  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
