import { describe, expect, test } from "bun:test";
import { seedF2 } from "../../support/index.ts";
import { errOf, kb } from "./helpers.ts";

// `ticket next` takes no holder (OQ-12), so it is not in this list.
const commands: Array<[string, string[]]> = [
  ["claim", ["ticket", "claim", "LPF1-1"]],
  ["release", ["ticket", "release", "LPF1-1"]],
  ["board release-claims", ["board", "release-claims"]],
];

describe("TC-CLI-016 holder: --as, KB_AGENT, neither", () => {
  test.each(commands)("%s", async (name, base) => {
    const home = await seedF2();
    const claimFirst = async () => {
      if (name === "release")
        await kb(home, ["ticket", "claim", "LPF1-1", "--as", "a"]);
    };
    await claimFirst();
    const flag = await kb(home, [...base, "--as", "a"]);
    expect(flag.exit).toBe(0);
    expect(flag.stdout + flag.stderr).toContain("a");

    await claimFirst();
    const env = await kb(home, base, { env: { KB_AGENT: "b" } });
    expect(env.exit).toBe(0);

    const none = await kb(home, base, { env: { KB_AGENT: "" } });
    expect(none.exit).toBe(2);
    expect(errOf(none).code).toBe("invalid_input");
    expect(errOf(none).message).toMatch(/holder|--as|KB_AGENT/);
  });
});
