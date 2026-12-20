// Generates contract/<name>.json from src/client `operations` (convention 5 / C-M16).
// Uses the same serialization as check-contract.ts.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  contractFromOperations,
  type OperationEntry,
  readContractVersion,
} from "./check-contract.ts";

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
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const versionPath = join(dir, "version.json");
  if (!existsSync(versionPath)) {
    writeFileSync(
      versionPath,
      `${JSON.stringify({ contractVersion: 1 }, null, 2)}\n`,
    );
  }
  const contractVersion = readContractVersion(dir);
  const generated = contractFromOperations(client.operations, contractVersion);
  for (const [name, content] of Object.entries(generated)) {
    writeFileSync(join(dir, name), content);
  }
  // clean up files that no longer correspond to an operation (keep version.json)
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    if (f === "version.json") continue;
    if (!(f in generated)) rmSync(join(dir, f));
  }
  console.log(`generated ${Object.keys(generated).length} contract files`);
}
