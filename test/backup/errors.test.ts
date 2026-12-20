import { describe, expect, test } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  productExitOf,
  runCli,
  seedF2,
  seedHome,
  tmpKbHome,
} from "../support/index.ts";
import { runningAsRoot, tmpDirTracked } from "../support/tmp.ts";

describe("backup errors", () => {
  test.skipIf(runningAsRoot)(
    "TC-BAK-030 backup_failed and restore_failed exit codes",
    async () => {
      const home = tmpKbHome();
      try {
        await seedHome(home, seedF2());
        const ro = tmpDirTracked("kb-err-");
        const bak = await (async () => {
          chmodSync(ro, 0o555);
          try {
            return await runCli(["backup", "--to", ro], { home });
          } finally {
            chmodSync(ro, 0o755);
          }
        })();
        expect(bak.exit).toBe(50);

        const bad = join(ro, "bad.sqlite");
        writeFileSync(bad, "not a database");
        const res = await runCli(["restore", bad, "--force"], { home });
        expect(res.exit).toBe(51);

        expect(await productExitOf("backup_failed")).toBe(50);
        expect(await productExitOf("restore_failed")).toBe(51);
      } finally {
        home.restore();
      }
    },
  );
});
