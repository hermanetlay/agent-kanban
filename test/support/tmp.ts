import { mkdtempSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const created = new Set<string>();

/**
 * A new temp directory under the OS temp dir. Every directory from here is removed
 * when the process exits, including the read-only ones (`chmod 0555` cases).
 */
export const tmpDirTracked = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.add(dir);
  return dir;
};

process.on("exit", () => {
  for (const dir of created) {
    try {
      chmodSync(dir, 0o755);
    } catch {
      // already gone
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * True as root, where a `chmod 0555` folder is still writable, so a "write fails" case
 * cannot fail. Use it with `test.skipIf` on those cases.
 */
export const runningAsRoot = process.getuid?.() === 0;
