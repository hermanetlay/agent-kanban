import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Effect, Layer } from "effect";
import { StoreLiveWith } from "../../src/core/store.ts";
import { errOf, json, kb } from "../adapters/cli/helpers.ts";
import { tmpKbHome } from "../support/index.ts";

describe("a new store", () => {
  test("an empty file, as a killed first command leaves it, gets its tables", async () => {
    const home = tmpKbHome();
    try {
      mkdirSync(home.home, { recursive: true });
      writeFileSync(home.file, "");
      const made = await kb(home, ["board", "create", "Alpha Board", "--json"]);
      expect(made.exit).toBe(0);
      expect(json(made.stdout).board_id).toBe("AB1");
    } finally {
      home.restore();
    }
  });

  test.each([0, 1, 7])(
    "a file with someone else's table (user_version %i) is refused and not written to",
    async (version) => {
      const home = tmpKbHome();
      try {
        mkdirSync(home.home, { recursive: true });
        const db = new Database(home.file, { create: true });
        db.run("create table mine (x)");
        db.run(`PRAGMA user_version = ${version}`);
        db.close();
        const before = readFileSync(home.file);

        const got = await kb(home, [
          "board",
          "create",
          "Alpha Board",
          "--json",
        ]);

        expect(errOf(got).code).toBe("not_a_store");
        expect(readFileSync(home.file)).toEqual(before);
      } finally {
        home.restore();
      }
    },
  );

  test("tables that appear before the write lock is taken are left alone", async () => {
    const home = tmpKbHome();
    try {
      // Another program fills the file after the first look at it.
      const intrude = (step: string) =>
        Effect.sync(() => {
          if (step !== "create-store") return;
          const db = new Database(home.file);
          db.run("create table mine (x)");
          db.close();
        });
      await Effect.runPromise(
        Effect.scoped(Layer.build(StoreLiveWith({ trace: intrude }))),
      );
      const db = new Database(home.file);
      const tables = db.query("select name from sqlite_master").all();
      db.close();
      expect(tables).toEqual([{ name: "mine" }]);
    } finally {
      home.restore();
    }
  });

  test.each(["DELETE", "WAL"])(
    "a new store that stays locked answers db_busy (journal mode %s)",
    async (mode) => {
      const home = tmpKbHome();
      try {
        mkdirSync(home.home, { recursive: true });
        const holder = new Database(home.file, { create: true });
        holder.run(`PRAGMA journal_mode = ${mode}`);
        holder.run("BEGIN IMMEDIATE");
        try {
          const got = await kb(home, ["board", "list", "--json"]);
          expect(errOf(got).code).toBe("db_busy");
        } finally {
          holder.close();
        }
      } finally {
        home.restore();
      }
    },
    15_000,
  );
});

test("a current store is opened without waiting for the write lock", async () => {
  const home = tmpKbHome();
  try {
    expect((await kb(home, ["board", "create", "Alpha Board"])).exit).toBe(0);
    const holder = new Database(home.file);
    holder.run("BEGIN IMMEDIATE");
    try {
      expect((await kb(home, ["board", "list"])).exit).toBe(0);
    } finally {
      holder.close();
    }
  } finally {
    home.restore();
  }
});

test("a new store is in WAL mode", async () => {
  const home = tmpKbHome();
  try {
    expect((await kb(home, ["board", "create", "Alpha Board"])).exit).toBe(0);
    const db = new Database(home.file);
    const mode = db.query("PRAGMA journal_mode").get();
    db.close();
    expect(mode).toEqual({ journal_mode: "wal" });
  } finally {
    home.restore();
  }
});
