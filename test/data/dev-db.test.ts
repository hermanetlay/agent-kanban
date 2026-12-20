import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CURRENT } from "../../src/core/migrations.ts";
import { tmpDirTracked } from "../support/tmp.ts";

describe("db:dev", () => {
  test("TC-DATA-028 db:dev rebuilds the dev database from all migrations", async () => {
    const dir = tmpDirTracked("kb-devdb-");
    try {
      mkdirSync(join(dir, ".dev"));
      const file = join(dir, ".dev", "kb.sqlite");
      const old = new Database(file);
      old.run("create table leftover (a integer)");
      old.run("insert into leftover values (1)");
      old.close();

      // scripts/db-dev.ts must export rebuildDevDb(dir) and not run on import.
      const mod = (await import("../../scripts/db-dev.ts")) as unknown as {
        rebuildDevDb?: (dir: string) => Promise<void>;
      };
      expect(typeof mod.rebuildDevDb).toBe("function");
      await mod.rebuildDevDb?.(dir);

      const db = new Database(file, { readonly: true });
      const names = (
        db
          .query(
            "select name from sqlite_master where type = 'table' and name not like 'sqlite_%'",
          )
          .all() as { name: string }[]
      ).map((r) => r.name);
      expect(names).not.toContain("leftover");
      for (const t of [
        "boards",
        "columns",
        "reltypes",
        "tickets",
        "ticket_bodies",
        "tags",
        "links",
        "claims",
        "claim_log",
      ])
        expect(names).toContain(t);
      expect(
        (db.query("pragma user_version").get() as { user_version: number })
          .user_version,
      ).toBe(CURRENT);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
