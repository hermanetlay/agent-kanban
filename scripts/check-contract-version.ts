// TC-CON-013 (RFC-0004 §7): contractVersion is bumped for a removal or a changed meaning, and
// not for an optional addition or a new operation. Compares contract/*.json at the last release
// tag (git) with the working tree. Required CI check.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

type Json = {
  properties?: Record<string, Json>;
  required?: string[];
  [k: string]: unknown;
};
export type Change = "none" | "additive" | "breaking";
type JsonDoc = {
  schema?: Json;
  definitions?: Record<string, Json>;
  [k: string]: unknown;
};

/** Classifies a change between two schemas of one operation. */
const stripMeta = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(stripMeta);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (k === "description") continue;
      out[k] = stripMeta(val);
    }
    return out;
  }
  return v;
};

const withoutKeys = (obj: Json, keys: string[]): Json => {
  const out: Json = {};
  for (const [k, v] of Object.entries(obj)) {
    if (keys.includes(k)) continue;
    out[k] = v as unknown;
  }
  return out;
};

const isDoc = (v: unknown): v is JsonDoc =>
  !!v &&
  typeof v === "object" &&
  "schema" in (v as Record<string, unknown>) &&
  ("definitions" in (v as Record<string, unknown>) ||
    "source" in (v as Record<string, unknown>) ||
    "dialect" in (v as Record<string, unknown>));

const asDoc = (
  v: Json | JsonDoc | undefined,
): { schema: Json | undefined; defs: Record<string, Json> } => {
  if (!v) return { schema: undefined, defs: {} };
  if (isDoc(v)) {
    return {
      schema: (v.schema as Json | undefined) ?? undefined,
      defs: (v.definitions as Record<string, Json> | undefined) ?? {},
    };
  }
  return { schema: v as Json, defs: {} };
};

const resolveRef = (
  node: Json | undefined,
  defs: Record<string, Json>,
  seen: Set<string>,
): Json | undefined => {
  if (!node || typeof node !== "object") return node;
  const ref = (node as Record<string, unknown>).$ref;
  if (typeof ref !== "string") return node;
  const m = ref.match(/^#\/(?:\$defs|definitions)\/(.+)$/);
  if (!m) return node;
  const name = decodeURIComponent(m[1] ?? "");
  if (seen.has(name)) return node; // recursive ref: treat as opaque
  const target = defs[name];
  if (!target) return node;
  seen.add(name);
  return resolveRef(target as Json, defs, seen);
};

const resolveNode = (
  node: Json | undefined,
  defs: Record<string, Json>,
): Json | undefined => resolveRef(node, defs, new Set());

const classifySchema = (
  old: Json | undefined,
  now: Json | undefined,
  oldDefs: Record<string, Json>,
  newDefs: Record<string, Json>,
): Change => {
  const o = resolveNode(old, oldDefs);
  const n = resolveNode(now, newDefs);
  if (!o) return "additive"; // new operation/field
  if (!n) return "breaking"; // removed operation/field
  let result: Change = "none";
  const oldProps = (o.properties ?? {}) as Record<string, Json>;
  const newProps = (n.properties ?? {}) as Record<string, Json>;
  for (const [k, v] of Object.entries(oldProps)) {
    const next = newProps[k];
    if (!next) return "breaking";
    const sub = classifySchema(v as Json, next as Json, oldDefs, newDefs);
    if (sub === "breaking") return "breaking";
    if (sub === "additive") result = "additive";
  }
  for (const k of Object.keys(newProps)) {
    if (k in oldProps) continue;
    if (((n.required ?? []) as string[]).includes(k)) return "breaking";
    result = "additive";
  }
  const oldReq = (o.required ?? []) as string[];
  const newReq = (n.required ?? []) as string[];
  for (const k of oldReq) {
    if (!newReq.includes(k)) result = result === "none" ? "additive" : result;
  }
  // An existing optional property becoming required is a breaking meaning change.
  for (const k of newReq) {
    if (!oldReq.includes(k) && k in oldProps) return "breaking";
  }
  // Any other schema difference (enum, items, anyOf, format, const, type, etc.)
  // except description is breaking. Compare with refs resolved for structural nodes.
  const oldRest = stripMeta(
    withoutKeys(o as Json, ["properties", "required", "description"]),
  );
  const newRest = stripMeta(
    withoutKeys(n as Json, ["properties", "required", "description"]),
  );
  if (JSON.stringify(oldRest) !== JSON.stringify(newRest)) return "breaking";
  return result;
};

/** Classifies a change between two operation schemas (bare schema or JsonSchemaDocument). */
export const classify = (
  old: Json | JsonDoc | undefined,
  now: Json | JsonDoc | undefined,
): Change => {
  const o = asDoc(old);
  const n = asDoc(now);
  return classifySchema(o.schema, n.schema, o.defs, n.defs);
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

const normalizeErrors = (v: unknown): string[] => {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string").sort();
};

/** Error list change: adding an error code callers can't ignore is breaking (RFC-0004 §7).
 * Call only when the old operation exists; a brand-new operation is additive as a whole. */
export const classifyErrors = (
  oldErrors: unknown,
  newErrors: unknown,
): Change => {
  const o = normalizeErrors(oldErrors);
  const n = normalizeErrors(newErrors);
  let result: Change = "none";
  for (const code of n) {
    if (!o.includes(code)) return "breaking"; // added error code
  }
  for (const code of o) {
    if (!n.includes(code)) result = "additive"; // removed error code
  }
  return result;
};

/** Classify a whole operation (input/output/errors). A missing old op means "new operation" (additive). */
export const classifyOperation = (
  oldOp:
    | { input?: Json | JsonDoc; output?: Json | JsonDoc; errors?: unknown }
    | undefined,
  newOp:
    | { input?: Json | JsonDoc; output?: Json | JsonDoc; errors?: unknown }
    | undefined,
): Change => {
  if (!newOp) return "breaking"; // removed operation
  if (!oldOp) return "additive"; // new operation (errors do not make it breaking)
  return worst(
    worst(
      classify(oldOp.input, newOp.input),
      classify(oldOp.output, newOp.output),
    ),
    classifyErrors(oldOp.errors, newOp.errors),
  );
};

if (import.meta.main) {
  if (process.argv.includes("--self-check")) {
    // Quick smoke on real Schema.toJsonSchemaDocument output (TC-CON-013 / RFC-0004 §7).
    const { Schema } = await import("effect");
    const doc = (s: Parameters<typeof Schema.toJsonSchemaDocument>[0]) =>
      Schema.toJsonSchemaDocument(s) as unknown as JsonDoc;
    const cases: Array<[string, Change, JsonDoc, JsonDoc]> = [
      [
        "optional add is additive",
        "additive",
        doc(Schema.Struct({ x: Schema.String })),
        doc(
          Schema.Struct({
            x: Schema.String,
            y: Schema.optionalKey(Schema.String),
          }),
        ),
      ],
      [
        "enum narrowed is breaking",
        "breaking",
        doc(Schema.Struct({ s: Schema.Literals(["a", "b"]) })),
        doc(Schema.Struct({ s: Schema.Literals(["a"]) })),
      ],
      [
        "description only is none",
        "none",
        doc(Schema.Struct({ x: Schema.String })),
        doc(Schema.Struct({ x: Schema.String.annotate({ description: "d" }) })),
      ],
    ];
    let failed = 0;
    for (const [name, want, a, b] of cases) {
      const got = classify(a, b);
      if (got !== want) {
        console.error(`self-check FAIL: ${name}: got ${got}, want ${want}`);
        failed++;
      } else {
        console.log(`self-check ok: ${name}`);
      }
    }
    // Also verify errors classification.
    const errCases: Array<[string, Change, unknown, unknown]> = [
      ["added error is breaking", "breaking", ["a"], ["a", "b"]],
      ["removed error is additive", "additive", ["a", "b"], ["a"]],
      ["same errors is none", "none", ["a"], ["a"]],
    ];
    for (const [name, want, a, b] of errCases) {
      const got = classifyErrors(a, b);
      if (got !== want) {
        console.error(`self-check FAIL: ${name}: got ${got}, want ${want}`);
        failed++;
      } else {
        console.log(`self-check ok: ${name}`);
      }
    }
    // New operation with declared errors is additive as a whole (RFC-0004 §7).
    const newOpGot = classifyOperation(undefined, {
      input: doc(Schema.Struct({ x: Schema.String })),
      output: doc(Schema.Struct({ ok: Schema.Boolean })),
      errors: ["invalid_input", "not_found"],
    });
    if (newOpGot !== "additive") {
      console.error(
        `self-check FAIL: new operation with errors: got ${newOpGot}, want additive`,
      );
      failed++;
    } else {
      console.log("self-check ok: new operation with errors is additive");
    }
    process.exit(failed ? 1 : 0);
  }

  const root = resolve(import.meta.dir, "..");
  const dir = join(root, "contract");
  const git = (...args: string[]) => {
    const p = Bun.spawnSync(["git", ...args], { cwd: root });
    return { code: p.exitCode, out: p.stdout.toString() };
  };
  const tag = git("describe", "--tags", "--abbrev=0");
  if (tag.code !== 0) {
    if (existsSync(dir)) {
      console.error(
        "contract/ exists but no release tag was found: tag a release first (git describe --tags failed; a shallow clone may need fetch-depth: 0)",
      );
      process.exit(1);
    }
    console.log("no contract/ and no release tag yet: nothing to compare");
    process.exit(0);
  }
  const ref = tag.out.trim();
  const isOpFile = (f: string) => f.endsWith(".json") && f !== "version.json";
  const names = readdirSync(dir).filter(isOpFile);
  const read = (
    f: string,
  ): {
    contractVersion?: number;
    input?: Json;
    output?: Json;
    errors?: unknown;
  } => JSON.parse(readFileSync(join(dir, f), "utf8"));
  const before = (f: string) => {
    const r = git("show", `${ref}:contract/${f}`);
    return r.code === 0
      ? (JSON.parse(r.out) as ReturnType<typeof read>)
      : undefined;
  };
  const beforeVersion = () => {
    const r = git("show", `${ref}:contract/version.json`);
    if (r.code !== 0) return 0;
    const raw = JSON.parse(r.out) as { contractVersion?: unknown };
    return typeof raw.contractVersion === "number" ? raw.contractVersion : 0;
  };
  const newVersionFile = (() => {
    try {
      const raw = JSON.parse(
        readFileSync(join(dir, "version.json"), "utf8"),
      ) as {
        contractVersion?: unknown;
      };
      return typeof raw.contractVersion === "number" ? raw.contractVersion : 0;
    } catch {
      return 0;
    }
  })();

  // Include operations removed since the tag (missing now => breaking).
  const tagged = git("ls-tree", "-r", "--name-only", ref, "contract");
  const taggedNames =
    tagged.code === 0
      ? tagged.out
          .split("\n")
          .map((s) => s.trim())
          .filter((s) => s.startsWith("contract/"))
          .map((s) => s.slice("contract/".length))
          .filter(isOpFile)
      : [];
  const allNames = [...new Set([...names, ...taggedNames])].sort();

  let change: Change = "none";
  for (const f of allNames) {
    const n = names.includes(f) ? read(f) : undefined;
    const o = before(f);
    change = worst(change, classifyOperation(o, n));
  }
  const oldV = beforeVersion();
  const newV = newVersionFile;
  const problems = checkBump(change, oldV, newV);
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}
