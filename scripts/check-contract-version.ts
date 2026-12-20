// TC-CON-013 (RFC-0004 §7): contractVersion is bumped for a removal or a changed meaning, and
// not for an optional addition or a new operation. Compares contract/*.json at the last release
// tag (git) with the working tree. Required CI check.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

type Json = {
  properties?: Record<string, Json>;
  required?: string[];
  [k: string]: unknown;
};
export type Change = "none" | "additive" | "breaking";

/** Classifies a change between two schemas of one operation. */
export const classify = (
  old: Json | undefined,
  now: Json | undefined,
): Change => {
  if (!old) return "additive"; // new operation
  if (!now) return "breaking"; // removed operation
  let result: Change = "none";
  const oldProps = old.properties ?? {};
  const newProps = now.properties ?? {};
  for (const [k, v] of Object.entries(oldProps)) {
    const n = newProps[k];
    if (!n) return "breaking";
    if (JSON.stringify(v.type) !== JSON.stringify(n.type)) return "breaking";
    const sub = classify(v, n);
    if (sub === "breaking") return "breaking";
    if (sub === "additive") result = "additive";
  }
  for (const k of Object.keys(newProps)) {
    if (k in oldProps) continue;
    if ((now.required ?? []).includes(k)) return "breaking";
    result = "additive";
  }
  for (const k of old.required ?? [])
    if (!(now.required ?? []).includes(k))
      result = result === "none" ? "additive" : result;
  return result;
};

/** Problems with the version bump, given the worst change over all operations. */
export const checkBump = (
  change: Change,
  oldVersion: number,
  newVersion: number,
): string[] => {
  const bumped = newVersion > oldVersion;
  if (change === "breaking" && !bumped)
    return [
      "contractVersion must be bumped for a removal or a changed meaning",
    ];
  if (change !== "breaking" && bumped)
    return [
      "contractVersion must not be bumped for an optional addition or a new operation",
    ];
  return [];
};

const worst = (a: Change, b: Change): Change =>
  a === "breaking" || b === "breaking"
    ? "breaking"
    : a === "additive" || b === "additive"
      ? "additive"
      : "none";

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const git = (...args: string[]) => {
    const p = Bun.spawnSync(["git", ...args], { cwd: root });
    return { code: p.exitCode, out: p.stdout.toString() };
  };
  const tag = git("describe", "--tags", "--abbrev=0");
  if (tag.code !== 0) {
    console.log("no release tag yet: nothing to compare");
    process.exit(0);
  }
  const ref = tag.out.trim();
  const dir = join(root, "contract");
  const names = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const read = (
    f: string,
  ): { contractVersion?: number; input?: Json; output?: Json } =>
    JSON.parse(readFileSync(join(dir, f), "utf8"));
  const before = (f: string) => {
    const r = git("show", `${ref}:contract/${f}`);
    return r.code === 0
      ? (JSON.parse(r.out) as ReturnType<typeof read>)
      : undefined;
  };
  let change: Change = "none";
  let oldV = 0;
  let newV = 0;
  for (const f of names) {
    const n = read(f);
    const o = before(f);
    newV = Math.max(newV, n.contractVersion ?? 0);
    oldV = Math.max(oldV, o?.contractVersion ?? 0);
    change = worst(change, classify(o?.input, n.input));
    change = worst(change, classify(o?.output, n.output));
  }
  const problems = checkBump(change, oldV, newV);
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
