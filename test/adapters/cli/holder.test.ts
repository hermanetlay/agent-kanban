import { afterEach, describe, expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import {
  cliHome,
  errOf,
  type Home,
  json,
  kb,
  type Out,
  rawSqlAt,
} from "./helpers.ts";

const homes: Home[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) home.restore();
});

// `ticket next` takes no holder (OQ-12), so it is not in this list.
const claimAs = async (home: Home, holder: string) => {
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
  const { holder } = releasedEntry(r);
  return typeof holder === "string" ? holder : undefined;
};

const forceReleaseActors = async (home: Home): Promise<string[]> => {
  const rows = await rawSqlAt<{ performed_by: string }>(
    home,
    "select performed_by from claim_log where action = 'force-release' order by id",
  );
  return rows.map((r) => r.performed_by);
};

describe("TC-CLI-016 holder: --as, KB_AGENT, neither", () => {
  test("claim: --as a wins over KB_AGENT=b", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const r = await kb(home, ["ticket", "claim", "LPF1-1", "--as", "a"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("a");
  });

  test("claim: KB_AGENT=b is the holder", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const r = await kb(home, ["ticket", "claim", "LPF1-1"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("b");
  });

  test("claim: neither is invalid_input naming the holder", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    const r = await kb(home, ["ticket", "claim", "LPF1-1"], {
      env: { KB_AGENT: undefined },
    });
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(errOf(r).message).toMatch(/holder|--as|KB_AGENT/);
  });

  test("release: --as a wins over KB_AGENT=b", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    await claimAs(home, "a");
    const r = await kb(home, ["ticket", "release", "LPF1-1", "--as", "a"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("a");
  });

  test("release: KB_AGENT=b is the holder", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    await claimAs(home, "b");
    const r = await kb(home, ["ticket", "release", "LPF1-1"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("b");
  });

  test("release: neither is invalid_input naming the holder", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    await claimAs(home, "a");
    const r = await kb(home, ["ticket", "release", "LPF1-1"], {
      env: { KB_AGENT: undefined },
    });
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(errOf(r).message).toMatch(/holder|--as|KB_AGENT/);
  });

  test("board release-claims: --as a wins over KB_AGENT=b", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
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
    expect(await forceReleaseActors(home)).toEqual(["a"]);
  });

  test("board release-claims: KB_AGENT=b is the holder", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    await claimAs(home, "agent-old");
    const r = await kb(home, ["board", "release-claims", "--board", "LPF1"], {
      env: { KB_AGENT: "b" },
    });
    expect(r.exit).toBe(0);
    expect(holderOf(r)).toBe("agent-old");
    expect(await forceReleaseActors(home)).toEqual(["b"]);
  });

  test("board release-claims: neither is invalid_input naming the holder", async () => {
    const home = await cliHome(seedF2());
    homes.push(home);
    await claimAs(home, "agent-old");
    const r = await kb(home, ["board", "release-claims", "--board", "LPF1"], {
      env: { KB_AGENT: undefined },
    });
    expect(r.exit).toBe(2);
    expect(errOf(r).code).toBe("invalid_input");
    expect(errOf(r).message).toMatch(/holder|--as|KB_AGENT/);
    expect(await forceReleaseActors(home)).toEqual([]);
  });
});
