// TC-CON-007: the generated JSON Schema equals the checked-in files in contract/.
// Assumes src/client/index.ts exports `operations: Record<string, { input: Schema; output: Schema }>`
// (RFC-0004). Each operation is written to contract/<name>.json as pretty JSON.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Schema } from "effect";

export const serialize = (doc: unknown): string =>
  `${JSON.stringify(doc, null, 2)}\n`;

/** Names whose generated text differs from the checked-in text (missing files count). */
export const compareContract = (
  generated: Record<string, string>,
  checkedIn: Record<string, string>,
): string[] => [
  ...Object.keys(generated).filter((k) => generated[k] !== checkedIn[k]),
  ...Object.keys(checkedIn).filter((k) => !(k in generated)),
];

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const dir = join(root, "contract");
  const client = (await import("../src/client/index.ts")) as unknown as {
    operations?: Record<string, { input: Schema.Top; output: Schema.Top }>;
  };
  if (!client.operations) {
    console.error("src/client does not export `operations` yet");
    process.exit(1);
  }
  const generated = Object.fromEntries(
    Object.entries(client.operations).map(([name, op]) => [
      `${name}.json`,
      serialize({
        input: Schema.toJsonSchemaDocument(op.input),
        output: Schema.toJsonSchemaDocument(op.output),
      }),
    ]),
  );
  const checkedIn = existsSync(dir)
    ? Object.fromEntries(
        readdirSync(dir)
          .filter((f) => f.endsWith(".json"))
          .map((f) => [f, readFileSync(join(dir, f), "utf8")]),
      )
    : {};
  const diff = compareContract(generated, checkedIn);
  for (const d of diff) console.error(`contract/${d} is out of date`);
  process.exit(diff.length ? 1 : 0);
}
