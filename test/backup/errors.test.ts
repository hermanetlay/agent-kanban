import { describe, expect, test } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { errorTable } from "../../src/client/errors.ts";
import { runCli, seedF2, tmpKbHome } from "../support/index.ts";
import { runningAsRoot, tmpDirTracked } from "../support/tmp.ts";

describe("backup errors", () => {
  test.skipIf(runningAsRoot)("TC-BAK-030 backup_failed and restore_failed exit codes", async () => {
    const home = await tmpKbHome();
    await seedF2();
    const ro = tmpDirTracked("kb-err-");
    chmodSync(ro, 0o555);
    const bak = await runCli(["backup", "--to", ro], { env: home.env });
    chmodSync(ro, 0o755);
    expect(bak.exit).toBe(50);

    const bad = join(ro, "bad.sqlite");
    writeFileSync(bad, "not a database");
    const res = await runCli(["restore", bad, "--force"], { env: home.env });
    expect(res.exit).toBe(51);

    const table = errorTable as Record<string, { exit: number }>;
    expect(table.backup_failed?.exit).toBe(50);
    expect(table.restore_failed?.exit).toBe(51);
  });
});
