import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { seedF2, seedHome, tmpKbHome } from "../../support/index.ts";
import { errOf, json, kb, type Out } from "./helpers.ts";

// `ticket next` takes no holder (OQ-12), so it is not in this list.
const seeded = async () => {
  const home = tmpKbHome();
  await seedHome(home, seedF2());
  return home;
};

const claimAs = async (
  home: Awaited<ReturnType<typeof seeded>>,
  holder: string,
) => {
  const r = await kb(home, ["ticket", "claim", "LPF1-1", "--as", holder]);
  expect(r.exit).toBe(0);
};

type Entry = Record<string, unknown>;

const releasedEntry = (r: Out): Entry => {
  const v = json(r.stdout);
  const entry = Array.isArray(v)
    ? v[0]
    : (v.released ?? v.claims ?? v.items ?? v);
  return entry as Entry;
};

const holderOf = (r: Out): string | undefined => {
  const e = releasedEntry(r);
  const field = e.holder ?? e.previous_holder ?? e.previousHolder ?? e.agent;
  return typeof field === "string" ? field : undefined;
};

const forceReleaseActors = (file: string): string[] => {
  const db = new Database(file);
  try {
    return (
      db
        .query(
          "select performed_by from claim_log where action = 'force-release' order by id",
        )
        .all() as Array<{ performed_by: string }>
    ).map((r) => r.performed_by);
  } finally {
    db.close();
  }
};

describe("TC-CLI-016 holder: --as, KB_AGENT, neither", () => {
  test("claim: --as a wins over KB_AGENT=b", async () => {
    const home = await seeded();
    const r = await kb(home, ["ticket", "claim", "LPF1-1", "--as", "a"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("a");
  });

  test("claim: KB_AGENT=b is the holder", async () => {
    const home = await seeded();
    const r = await kb(home, ["ticket", "claim", "LPF1-1"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("b");
  });

  test("claim: neither is invalid_input naming the holder", async () => {
    const home = await seeded();
    const r = await kb(home, ["ticket", "claim", "LPF1-1"], {
      env: { KB_AGENT: undefined },
    });
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(errOf(r).message).toMatch(/holder|--as|KB_AGENT/);
  });

  test("release: --as a wins over KB_AGENT=b", async () => {
    const home = await seeded();
    await claimAs(home, "a");
    const r = await kb(home, ["ticket", "release", "LPF1-1", "--as", "a"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("a");
  });

  test("release: KB_AGENT=b is the holder", async () => {
    const home = await seeded();
    await claimAs(home, "b");
    const r = await kb(home, ["ticket", "release", "LPF1-1"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("b");
  });

  test("release: neither is invalid_input naming the holder", async () => {
    const home = await seeded();
    await claimAs(home, "a");
    const r = await kb(home, ["ticket", "release", "LPF1-1"], {
      env: { KB_AGENT: undefined },
    });
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(errOf(r).message).toMatch(/holder|--as|KB_AGENT/);
  });

  test("board release-claims: --as a wins over KB_AGENT=b", async () => {
    const home = await seeded();
    // A distinct former holder makes the released entry itself uninformative
    // about the actor; the claim log records who ran the command.
    await claimAs(home, "agent-old");
    const r = await kb(
      home,
      ["board", "release-claims", "--board", "LPF1", "--as", "a"],
      { env: { KB_AGENT: "b" } },
    );
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("agent-old");
    expect(forceReleaseActors(home.file)).toEqual(["a"]);
  });

  test("board release-claims: KB_AGENT=b is the holder", async () => {
    const home = await seeded();
    await claimAs(home, "agent-old");
    const r = await kb(home, ["board", "release-claims", "--board", "LPF1"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("agent-old");
    expect(forceReleaseActors(home.file)).toEqual(["b"]);
  });

  test("board release-claims: neither is invalid_input naming the holder", async () => {
    const home = await seeded();
    await claimAs(home, "agent-old");
    const r = await kb(home, ["board", "release-claims", "--board", "LPF1"], {
      env: { KB_AGENT: undefined },
    });
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(errOf(r).message).toMatch(/holder|--as|KB_AGENT/);
    expect(forceReleaseActors(home.file)).toEqual([]);
  });
});
