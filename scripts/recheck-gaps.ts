// Repeats the doubtful results of a gap check: `bun run recheck-gaps <report folder>`.
//
// The gap check stops a changed copy that looks idle and reports it as caught, by the
// built-in law "no progress" (TanStack/oracles issues 148 and 149). Many of those changes
// pass every oracle. This script makes each doubtful change in a copy of the repository,
// runs the oracles that own it, and says what really happens. The report folder is the
// one that holds the `summary.md` named in the `done` line.
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

interface Change {
  readonly source: string;
  readonly position: number;
  readonly line: number;
  readonly function: string;
  readonly operator: string;
  readonly original: string;
  readonly replacement: string | null;
  readonly outcome: string;
  readonly laws?: readonly string[];
  readonly oracleFiles?: readonly string[];
}

const root = resolve(import.meta.dir, "..");
/** Long enough for the oracles of one change. A change can also make the code loop forever. */
const LIMIT_SECONDS = 120;

const report = process.argv[2];
if (report === undefined) {
  console.error("Usage: bun run recheck-gaps <report folder>");
  process.exit(2);
}
const { results } = JSON.parse(
  readFileSync(join(report, "results.json"), "utf8"),
) as { results: readonly Change[] };

const doubtful = results.filter(
  ({ outcome, laws, oracleFiles }) =>
    oracleFiles?.length &&
    outcome !== "uncovered" &&
    (outcome !== "killed" || laws?.includes("no progress")),
);

/** The file with the change in it, or null when the file is no longer the one of the report. */
const changed = (c: Change): string | null => {
  const text = readFileSync(join(root, c.source), "utf8");
  // The position of `?.` is that of the expression before it.
  const at = text.indexOf(c.original, c.position);
  if (at < 0 || (at !== c.position && c.operator !== "optional-chain"))
    return null;
  const rest = text.slice(at + c.original.length);
  return (
    text.slice(0, at) +
    (c.replacement ?? "") +
    (c.operator === "field-drop" ? rest.replace(/^\s*,/, "") : rest)
  );
};

type Verdict = "caught" | "NOT CAUGHT" | "does not load" | "out of time";

const runOracles = async (
  folder: string,
  files: readonly string[],
): Promise<Verdict> => {
  const run = Bun.spawn(
    [
      ...["bun", "--bun", "node_modules/vitest/vitest.mjs", "run", "--bail=1"],
      ...files,
    ],
    {
      cwd: folder,
      stdout: "pipe",
      stderr: "ignore",
      timeout: LIMIT_SECONDS * 1000,
      killSignal: "SIGKILL",
    },
  );
  const output = await new Response(run.stdout).text();
  const exit = await run.exited;
  if (run.signalCode !== null) return "out of time";
  if (exit === 0) return "NOT CAUGHT";
  return /Tests .*failed/.test(output) ? "caught" : "does not load";
};

const copies: string[] = [];
const makeCopy = (): string => {
  const folder = mkdtempSync(join(tmpdir(), "kb-recheck-gaps-"));
  copies.push(folder);
  cpSync(root, folder, {
    recursive: true,
    filter: (path) => !/^(node_modules|\.git)(\/|$)/.test(relative(root, path)),
  });
  symlinkSync(join(root, "node_modules"), join(folder, "node_modules"));
  return folder;
};

const waiting = [...doubtful];
const lines: string[] = [];
const count: Record<string, number> = {};
const note = (verdict: string, c: Change) => {
  count[verdict] = (count[verdict] ?? 0) + 1;
  if (verdict === "caught") return;
  const short = (text: string) => text.replace(/\s+/g, " ").slice(0, 60);
  lines.push(
    `${verdict}: ${c.source}:${c.line} ${c.function} \`${short(c.original)}\` → \`${short(c.replacement ?? "")}\``,
  );
};

const worker = async () => {
  const folder = makeCopy();
  for (let c = waiting.shift(); c !== undefined; c = waiting.shift()) {
    const text = changed(c);
    if (text === null) {
      note("file has changed", c);
      continue;
    }
    const file = join(folder, c.source);
    writeFileSync(file, text);
    // The report names the oracle files of the folder that it was made in.
    const oracles = (c.oracleFiles ?? []).map((path) =>
      path.slice(path.lastIndexOf("test/oracles/")),
    );
    note(await runOracles(folder, oracles), c);
    cpSync(join(root, c.source), file);
  }
};

try {
  const files = [
    ...new Set(doubtful.flatMap(({ oracleFiles }) => oracleFiles ?? [])),
  ].map((path) => path.slice(path.lastIndexOf("test/oracles/")));
  // An oracle that fails without a change would call every change caught.
  // One file at a time: the limit is not meant for all of them together.
  const broken: string[] = [];
  for (const file of files) {
    const verdict = await runOracles(root, [file]);
    if (verdict !== "NOT CAUGHT")
      broken.push(
        `${file}: ${verdict === "caught" ? "fails" : verdict} without a change. Fix that first.`,
      );
  }
  if (broken.length > 0) {
    console.error(broken.join("\n"));
    process.exitCode = 1;
  } else {
    const workers = Math.min(4, Math.ceil(availableParallelism() / 2));
    await Promise.all(Array.from({ length: workers }, worker));
    console.log(lines.sort().join("\n"));
    console.log(
      `recheck-gaps: ${doubtful.length} doubtful of ${results.length} changes; ${
        Object.entries(count)
          .map(([verdict, n]) => `${n} ${verdict}`)
          .join(", ") || "nothing to do"
      }`,
    );
  }
} finally {
  for (const folder of copies) rmSync(folder, { recursive: true, force: true });
}
