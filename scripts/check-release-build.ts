// TC-CONC-015: the fault hook is not in release builds. Builds the executable, then checks that
// the test layer's marker/symbol strings are absent and a write behaves normally with a fault
// variable set (no fault is injected).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const MARKERS = [
  "kb-test-fault-hook", // FAULT_MARKER in test/support/faults.ts
  "makeFaultHook",
  "InjectedFault",
  "withFault",
];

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
  for (const marker of MARKERS) {
    if (bytes.includes(marker)) {
      problems.push(
        `fault-hook marker/symbol "${marker}" is in the executable`,
      );
    }
  }
  const text = readFileSync(join(root, "src/main.ts"), "utf8");
  if (/KB_FAULT|withFault|makeFaultHook|InjectedFault/.test(text))
    problems.push("src/main.ts wires a fault hook or reads a fault switch");

  const home = mkdtempSync(join(tmpdir(), "kb-release-"));
  try {
    const faultEnv = {
      KB_HOME: home,
      KB_FAULT: "tickets.create.after-ticket-insert",
      KB_FAULT_POINT: "tickets.create.after-ticket-insert",
    };
    const board = run(
      [exe, "board", "create", "Release Check", "--json"],
      faultEnv,
    );
    if (board.code !== 0) {
      problems.push(`board create with fault var set failed: ${board.out}`);
    } else {
      let boardId = "";
      try {
        boardId = String(JSON.parse(board.out).board_id ?? "");
      } catch {
        // ignore parse error; will fail the existence check below
      }
      const ticket = run(
        [
          exe,
          "ticket",
          "create",
          "--title",
          "Probe",
          "--board",
          boardId,
          "--json",
        ],
        faultEnv,
      );
      if (ticket.code !== 0) {
        problems.push(`ticket create with fault var set failed: ${ticket.out}`);
      }
      const boards = run([exe, "board", "list", "--json"], { KB_HOME: home });
      if (
        boards.code !== 0 ||
        !boards.out.includes(boardId || "Release Check")
      ) {
        problems.push(
          `created board not present after fault-var probe: ${boards.out}`,
        );
      }
      const tickets = run(
        [exe, "ticket", "list", "--board", boardId, "--json"],
        {
          KB_HOME: home,
        },
      );
      if (tickets.code !== 0 || !tickets.out.includes("Probe")) {
        problems.push(
          `created ticket not present after fault-var probe: ${tickets.out}`,
        );
      }
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }

  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
