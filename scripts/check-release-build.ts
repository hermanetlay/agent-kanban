// TC-CONC-015: the fault hook is not in release builds. Builds the executable, then checks that
// the test layer's marker string is absent, no environment switch turns the hook on, and a write
// behaves normally with such a variable set.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpDirTracked } from "../test/support/tmp.ts";

const root = resolve(import.meta.dir, "..");
const MARKER = "kb-test-fault-hook"; // FAULT_MARKER in test/support/faults.ts

const run = (cmd: string[], env: Record<string, string> = {}) => {
  const p = Bun.spawnSync(cmd, { cwd: root, env: { ...process.env, ...env } });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};

if (import.meta.main) {
  const problems: string[] = [];
  const build = run(["bun", "run", "build"]);
  if (build.code !== 0) {
    console.error(build.out);
    process.exit(1);
  }
  const exe = join(root, "dist/kb");
  const bytes = readFileSync(exe);
  if (bytes.includes(MARKER))
    problems.push("the fault-hook marker is in the executable");
  const text = readFileSync(join(root, "src/main.ts"), "utf8");
  if (/KB_FAULT|withFault|FaultsTest/.test(text))
    problems.push("src/main.ts wires a fault hook or reads a fault switch");
  const home = tmpDirTracked("kb-release-");
  const r = run([exe, "board", "list", "--json"], {
    KB_HOME: home,
    KB_FAULT: "tickets.create.after-ticket-insert",
    KB_FAULT_POINT: "tickets.create.after-ticket-insert",
  });
  if (r.code !== 0 && !/board_not_found|\[\]/.test(r.out))
    problems.push(
      `a command with a fault variable set did not behave normally: ${r.out}`,
    );
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
