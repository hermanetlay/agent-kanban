import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  checkMigrationFiles,
  type MigrationFile,
} from "../../scripts/check-migration-files.ts";

const dir = resolve(import.meta.dir, "../../migrations");

const real = (): MigrationFile[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));

const ok = (n: number) =>
  `create table t${n} (a integer) strict;\nPRAGMA user_version = ${n};\n`;

describe("migration files", () => {
  test("TC-DATA-022 the real migration files follow the rules", () => {
    expect(checkMigrationFiles(real())).toEqual([]);
  });

  test("TC-DATA-022 the checker accepts good files and rejects bad ones", () => {
    const good = [
      { name: "0001_init.sql", text: ok(1) },
      { name: "0002_more.sql", text: ok(2) },
    ];
    expect(checkMigrationFiles(good)).toEqual([]);
    const reject = (files: MigrationFile[], needle: string) => {
      const problems = checkMigrationFiles(files);
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.join("\n")).toContain(needle);
    };
    reject([{ name: "init.sql", text: ok(1) }], "init.sql");
    reject([{ name: "0002_more.sql", text: ok(2) }], "gap");
    reject(
      [{ name: "0001_init.sql", text: `select "x";\n${ok(1)}` }],
      "double-quoted",
    );
    reject(
      [
        {
          name: "0001_init.sql",
          text: `create trigger tr after insert on t begin select 1; end;\n${ok(1)}`,
        },
      ],
      "TRIGGER",
    );
    reject(
      [{ name: "0001_init.sql", text: "create table t (a integer) strict;\n" }],
      "user_version",
    );
    reject([{ name: "0001_init.sql", text: ok(2) }], "user_version");
  });
});

describe("ci workflow", () => {
  test("TC-REL-015 CI builds the library and checks generated files before bun test", () => {
    const wf = Bun.YAML.parse(
      readFileSync(join(dir, "../.github/workflows/ci.yml"), "utf8"),
    ) as { jobs: { check: { steps: { run?: string }[] } } };
    const runs = wf.jobs.check.steps.map((s) => s.run ?? "");
    const at = (needle: string) => runs.findIndex((r) => r.includes(needle));
    const order = [
      at("sqlite:build"),
      at("db:dev"),
      at("bun run lint"),
      // check-generated.ts regenerates twice and runs `git diff --exit-code` itself.
      at("scripts/check-generated.ts"),
      at("bun test"),
    ];
    for (const i of order) expect(i).toBeGreaterThanOrEqual(0);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
