import { expect, test } from "bun:test";
import { version, versionLine } from "../src/version.ts";

test("kb reports its version", () => {
  expect(version).toMatch(/^\d+\.\d+\.\d+/);
  expect(versionLine()).toBe(`kb ${version}`);
});
