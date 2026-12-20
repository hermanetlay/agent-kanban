import { expect, test } from "bun:test";
import { seedF2, snapshot } from "../../support/index.ts";
import { errOf, kb } from "./helpers.ts";

test("TC-CLI-010 column commands", async () => {
  const home = await seedF2();
  const list = async () => (await kb(home, ["column", "list"])).stdout;
  expect(await list()).toContain("todo");

  expect((await kb(home, ["column", "add", "review"])).exit).toBe(0);
  expect(await list()).toContain("review");
  expect((await kb(home, ["column", "rename", "review", "qa"])).exit).toBe(0);
  const l = await list();
  expect(l).toContain("qa");
  expect(l).not.toContain("review");

  // todo holds LPF1-2 and LPF1-3: removal needs a target
  const before = await snapshot();
  const r = await kb(home, ["column", "remove", "todo"]);
  expect(r.exit).toBe(25);
  expect(errOf(r).code).toBe("column_not_empty");
  expect(await snapshot()).toEqual(before);

  const m = await kb(home, [
    "column",
    "remove",
    "todo",
    "--move-to",
    "backlog",
  ]);
  expect(m.exit).toBe(0);
  expect(await list()).not.toContain("todo");
  const t = await kb(home, ["ticket", "get", "LPF1-2"]);
  expect(t.stdout).toContain("backlog");

  // an empty column removes without a target
  expect((await kb(home, ["column", "remove", "qa"])).exit).toBe(0);
});
