import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { seedF1, seedF2, seedF3 } from "../../support/index.ts";
import {
  cliHome,
  errOf,
  type Home,
  json,
  kb,
  storeSnapshot,
  tmpDir,
  writeTmp,
} from "./helpers.ts";

const homes: Home[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) home.restore();
});

const VALID = "---\ntitle: From file\ncolumn: todo\n---\nbody text\n";

/** A template resolved against a board uses the board's real column IDs, not placeholders. */
const expectBoardTemplate = (text: string): void => {
  expect(text).toContain("backlog, todo, in-progress, review, done");
  expect(text).toContain("# column: backlog");
  expect(text).not.toContain("<column id>");
  expect(text).not.toContain("<BOARD ID>");
};

describe("ticket markdown", () => {
  test("TC-CLI-009 the template board exception", async () => {
    const home = await cliHome(seedF3());
    homes.push(home);
    const r = await kb(home, ["ticket", "template"]);
    expect(r.exit).toBe(0);
    expect(r.stdout).toContain("<column id>");
  });

  test("TC-CLI-013 create with both flags and --from", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const f = writeTmp("f.md", VALID);
    const before = await storeSnapshot(home);
    const r = await kb(home, ["ticket", "create", "--title", "T", "--from", f]);
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(errOf(r).message).toMatch(/together/i);
    expect(await storeSnapshot(home)).toEqual(before);
  });

  test("create --from places the ticket next to another one", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const f = writeTmp("f.md", VALID);
    const first = json(
      (await kb(home, ["ticket", "create", "--from", f, "--json"])).stdout,
    );
    const top = json(
      (await kb(home, ["ticket", "create", "--from", f, "--json"])).stdout,
    );
    const r = await kb(home, [
      "ticket",
      "create",
      "--from",
      f,
      "--after",
      top.id,
      "--json",
    ]);
    expect(r.exit).toBe(0);
    const list = json(
      (await kb(home, ["ticket", "list", "--column", "todo", "--json"])).stdout,
    );
    const ids = list.tickets.map((t: { id: string }) => t.id);
    expect(ids.slice(0, 3)).toEqual([top.id, json(r.stdout).id, first.id]);
  });

  test("a word that looks like a flag is a missing value, not a request", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const before = await storeSnapshot(home);
    for (const word of ["--version", "--help", "-h", "--wizard"]) {
      const r = await kb(home, [
        "ticket",
        "create",
        "--title",
        "T",
        "--body",
        word,
      ]);
      expect(r.exit).toBe(2);
      expect(errOf(r).code).toBe("invalid_input");
    }
    expect(await storeSnapshot(home)).toEqual(before);
  });

  test("a file that cannot be read as a ticket names the line in the JSON", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const f = writeTmp("f.md", "---\ntitle: T\nnope\n---\n");
    const r = await kb(home, ["ticket", "create", "--from", f, "--json"]);
    expect(errOf(r)).toMatchObject({ code: "invalid_input", line: 3 });
    const other = await kb(home, ["ticket", "create", "--title", "", "--json"]);
    expect(errOf(other)).not.toHaveProperty("line");
  });

  test("TC-CLI-019 export prints markdown even when piped", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const r = await kb(home, ["ticket", "export", "LPF1-1"], { tty: false });
    expect(r.exit).toBe(0);
    expect(r.stdout.startsWith("---\nid: LPF1-1")).toBe(true);
    const j = await kb(home, ["ticket", "export", "LPF1-1", "--json"], {
      tty: false,
    });
    const v = json(j.stdout);
    expect(JSON.stringify(v)).toContain("id: LPF1-1");
  });

  test("TC-CLI-020 --to refuses to overwrite and honours --force", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const f = writeTmp("f.md", "other");
    const e = await kb(home, ["ticket", "export", "LPF1-1", "--to", f]);
    expect(e.exit).toBe(8);
    expect(errOf(e).code).toBe("file_exists");
    expect(readFileSync(f, "utf8")).toBe("other");
    expect(
      (await kb(home, ["ticket", "export", "LPF1-1", "--to", f, "--force"]))
        .exit,
    ).toBe(0);
    expect(readFileSync(f, "utf8")).toContain("id: LPF1-1");

    const g = writeTmp("g.md", "other");
    const t = await kb(home, ["ticket", "template", "--to", g]);
    expect(t.exit).toBe(8);
    expect(readFileSync(g, "utf8")).toBe("other");
    expect(
      (await kb(home, ["ticket", "template", "--to", g, "--force"])).exit,
    ).toBe(0);
    expectBoardTemplate(readFileSync(g, "utf8"));
  });

  test.skipIf(process.getuid?.() === 0)(
    "TC-CLI-021 --to leaves no half file",
    async () => {
      const home = await cliHome(seedF2());
      homes.push(home);

      // read-only directory: the temp file cannot be created at all
      const ro = join(tmpDir(), "ro");
      mkdirSync(ro);
      chmodSync(ro, 0o555);
      try {
        const r = await kb(home, [
          "ticket",
          "export",
          "LPF1-1",
          "--to",
          join(ro, "f.md"),
        ]);
        expect(r.exit).not.toBe(0);
        expect(readdirSync(ro)).toEqual([]);
      } finally {
        chmodSync(ro, 0o755);
      }

      // rename target is a directory: temp write succeeds, rename fails —
      // this exercises temp-and-rename atomicity (no temp file left behind)
      const dir = join(tmpDir(), "target-is-dir");
      mkdirSync(dir);
      const target = join(dir, "f.md");
      mkdirSync(target); // the would-be output path is a directory
      const before = readdirSync(dir);
      const r2 = await kb(home, [
        "ticket",
        "export",
        "LPF1-1",
        "--to",
        target,
        "--force",
      ]);
      expect(r2.exit).not.toBe(0);
      // no half file and no temp file left; only the original directory remains
      expect(readdirSync(dir)).toEqual(before);
    },
  );

  test("TC-CLI-022 --from file and stdin", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const f = writeTmp("f.md", VALID);
    expect((await kb(home, ["ticket", "create", "--from", f])).exit).toBe(0);
    expect(
      (await kb(home, ["ticket", "create", "--from", "-"], { stdin: VALID }))
        .exit,
    ).toBe(0);
    expect(
      (await kb(home, ["ticket", "update", "LPF1-1", "--from", f])).exit,
    ).toBe(0);
    const missing = await kb(home, [
      "ticket",
      "update",
      "LPF1-1",
      "--from",
      "missing.md",
    ]);
    expect(missing.exit).toBe(2);
    expect(missing.stderr).toContain("missing.md");
  });

  test("TC-CLI-023 update --from conflict", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const f = join(tmpDir(), "f.md");
    await kb(home, ["ticket", "export", "LPF1-1", "--to", f]);
    await kb(home, [
      "ticket",
      "update",
      "LPF1-1",
      "--title",
      "Changed elsewhere",
    ]);
    const r = await kb(home, ["ticket", "update", "LPF1-1", "--from", f]);
    expect(r.exit).toBe(24);
    const e = errOf(r);
    expect(e.code).toBe("ticket_changed");
    expect(e.expected_rev).toBe(1);
    expect(e.current_rev).toBe(2);
    expect(
      (await kb(home, ["ticket", "update", "LPF1-1", "--from", f, "--force"]))
        .exit,
    ).toBe(0);
  });

  test("TC-CLI-024 warnings go to stderr", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const f = writeTmp(
      "f.md",
      "---\ntitle: X\ncolumn: review\nfoo: 1\n---\nbody\n",
    );
    const r = await kb(home, [
      "ticket",
      "update",
      "LPF1-1",
      "--from",
      f,
      "--json",
    ]);
    expect(r.exit).toBe(0);
    expect(r.stderr.match(/warning/gi)?.length).toBeGreaterThanOrEqual(2);
    expect(() => json(r.stdout)).not.toThrow();
  });

  test("TC-CLI-025 template output", async () => {
    const home = await cliHome(seedF1());
    homes.push(home);
    const out = await kb(home, ["ticket", "template"]);
    expect(out.exit).toBe(0);
    expectBoardTemplate(out.stdout);
    const f = join(tmpDir(), "t.md");
    expect((await kb(home, ["ticket", "template", "--to", f])).exit).toBe(0);
    expect(existsSync(f)).toBe(true);
    expectBoardTemplate(readFileSync(f, "utf8"));
    const j = await kb(home, [
      "ticket",
      "template",
      "--board",
      "LPF1",
      "--json",
    ]);
    const wrapped = JSON.stringify(json(j.stdout));
    expect(wrapped).toContain("backlog, todo, in-progress, review, done");
    expect(wrapped).not.toContain("<column id>");
    expect(wrapped).not.toContain("<BOARD ID>");
    const filled = readFileSync(f, "utf8").replace(
      /^title:.*$/m,
      "title: Filled in",
    );
    writeFileSync(f, filled);
    const c = await kb(home, ["ticket", "create", "--from", f]);
    expect(c.exit).toBe(0);
    expect(c.stdout).toContain("Filled in");
  });

  test("TC-CLI-034 create --from follows the board rule", async () => {
    const home = await cliHome(seedF3());
    homes.push(home);
    const f = writeTmp("f.md", VALID);
    const no = await kb(home, ["ticket", "create", "--from", f]);
    expect(no.exit).toBe(3);
    expect(errOf(no).code).toBe("board_required");
    const ok = await kb(home, [
      "ticket",
      "create",
      "--from",
      f,
      "--board",
      "OT1",
    ]);
    expect(ok.exit).toBe(0);
    expect(ok.stdout).toContain("OT1-2");
  });
});
