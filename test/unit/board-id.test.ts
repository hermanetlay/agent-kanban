import { describe, expect, test } from "bun:test";
import { boardIdFor, boardIdLetters } from "../../src/core/index.ts";

describe("board id", () => {
  test("TC-BRD-002 board ID from a name", () => {
    const cases: [string, string][] = [
      ["Learning Platform FE", "LPF1"],
      ["learning-platform-fe", "LPF1"],
      ["learning_platform_fe", "LPF1"],
      ["Learning  Platform", "LP1"],
      ["Ops", "O1"],
      ["a-b_c d", "ABCD1"],
      ["  Learning Platform FE  ", "LPF1"],
    ];
    for (const [name, id] of cases) {
      expect(boardIdFor(name, [])).toBe(id);
    }
  });

  test("TC-BRD-025 letters in a board ID", () => {
    expect(boardIdLetters("Learning Platform FE")).toBe("LPF");
    // A word starting with a digit adds no letter (OQ-3).
    expect(boardIdLetters("2nd Try Board")).toBe("TB");
    // At most five letters (OQ-3).
    expect(boardIdLetters("One Two Three Four Five Six Seven")).toBe("OTTFF");
    expect(boardIdLetters("a-b_c d")).toBe("ABCD");
  });
});
