// TC-CON-007: the generated JSON Schema equals the checked-in files in contract/.
// Uses the convention-5 operation table shape exported by src/client/index.ts.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Schema } from "effect";

export const serialize = (doc: unknown): string =>
  `${JSON.stringify(doc, null, 2)}\n`;

export type OperationEntry = {
  input: Schema.Top;
  output: Schema.Top;
  errors?: readonly string[];
  surfaces?: readonly string[];
};

/** Names whose generated text differs from the checked-in text (missing files count). */
export const compareContract = (
  generated: Record<string, string>,
  checkedIn: Record<string, string>,
): string[] => [
  ...Object.keys(generated).filter((k) => generated[k] !== checkedIn[k]),
  ...Object.keys(checkedIn).filter((k) => !(k in generated)),
];

export const readContractVersion = (dir: string): number => {
  const p = join(dir, "version.json");
  if (!existsSync(p)) return 1;
  const raw = JSON.parse(readFileSync(p, "utf8")) as {
    contractVersion?: unknown;
  };
  return typeof raw.contractVersion === "number" ? raw.contractVersion : 1;
};

export const contractFromOperations = (
  operations: Record<string, OperationEntry>,
  contractVersion: number,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(operations).map(([name, op]) => [
      `${name}.json`,
      serialize({
        contractVersion,
        input: Schema.toJsonSchemaDocument(op.input),
        output: Schema.toJsonSchemaDocument(op.output),
        errors: op.errors ?? [],
        surfaces: op.surfaces ?? [],
      }),
    ]),
  );

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const dir = join(root, "contract");
  const client = (await import("../src/client/index.ts")) as unknown as {
    operations?: Record<string, OperationEntry>;
  };
  if (!client.operations) {
    console.error("src/client does not export `operations` yet");
    process.exit(1);
  }
  const contractVersion = readContractVersion(dir);
  const generated = contractFromOperations(client.operations, contractVersion);
  const checkedIn = existsSync(dir)
    ? Object.fromEntries(
        readdirSync(dir)
          .filter((f) => f.endsWith(".json") && f !== "version.json")
          .map((f) => [f, readFileSync(join(dir, f), "utf8")]),
      )
    : {};
  const diff = compareContract(generated, checkedIn);
  for (const d of diff) console.error(`contract/${d} is out of date`);
  process.exit(diff.length ? 1 : 0);
}
