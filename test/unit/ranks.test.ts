import { describe, expect, test } from "bun:test";
// Planned module (RFC-0002 §4, RFC-0003 §2): pure rank functions.
import { rankBetween } from "../../src/core/ranks.ts";

const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("ranks", () => {
  test("TC-RNK-001 rankBetween is strictly between", () => {
    const pairs: [string, string][] = [
      ["a", "b"],
      ["a", "c"],
      ["azzzzzzz", "b"],
      ["m1234567890", "m1234567891"],
      ["a", "a1"],
      ["a0z", "a1"],
    ];
    for (const [a, b] of pairs) {
      const r = rankBetween(a, b);
      expect(a < r).toBe(true);
      expect(r < b).toBe(true);
    }
  });

  test("TC-RNK-002 open sides", () => {
    expect(rankBetween("a", null) > "a").toBe(true);
    expect(rankBetween(null, "m") < "m").toBe(true);
    const first = rankBetween(null, null);
    expect(first.length).toBeGreaterThan(0);
    expect(first).toMatch(/^[0-9a-z]+$/);
  });

  test("TC-RNK-003 the result never ends in 0", () => {
    const rnd = mulberry32(3);
    const chars = "0123456789abcdefghijklmnopqrstuvwxyz";
    const word = () => {
      const n = 1 + Math.floor(rnd() * 4);
      let s = "";
      for (let i = 0; i < n; i++) s += chars[Math.floor(rnd() * 36)];
      return s.replace(/0+$/, "") || "1";
    };
    for (let i = 0; i < 10_000; i++) {
      const x = word();
      const y = word();
      if (x === y) continue;
      const [a, b] = x < y ? [x, y] : [y, x];
      const r = rankBetween(a, b);
      expect(r.endsWith("0")).toBe(false);
      expect(r).toMatch(/^[0-9a-z]+$/);
    }
  });

  test("TC-RNK-004 10,000 random inserts keep order and never collide", () => {
    const rnd = mulberry32(4);
    const ranks: string[] = [];
    for (let i = 0; i < 10_000; i++) {
      const at = Math.floor(rnd() * (ranks.length + 1));
      const r = rankBetween(ranks[at - 1] ?? null, ranks[at] ?? null);
      ranks.splice(at, 0, r);
    }
    for (let i = 1; i < ranks.length; i++) {
      expect((ranks[i - 1] as string) < (ranks[i] as string)).toBe(true);
    }
    expect(new Set(ranks).size).toBe(10_000);
  });

  test("TC-RNK-005 repeated inserts into one gap lengthen the rank", () => {
    const run = (after: boolean) => {
      const a = "a";
      const b = "b";
      let prev = after ? b : a;
      const seen = new Set<string>();
      let firstLong = 0;
      for (let i = 1; i <= 2000; i++) {
        const r = after ? rankBetween(a, prev) : rankBetween(prev, b);
        expect(a < r && r < b).toBe(true);
        expect(seen.has(r)).toBe(false);
        seen.add(r);
        if (firstLong === 0 && r.length > 32) firstLong = i;
        prev = r;
      }
      return firstLong;
    };
    // Numbers assume the fractional-indexing midpoint rule; recompute once if rankBetween differs.
    expect(run(true)).toBe(156);
    expect(run(false)).toBe(187);
  });

  test("TC-RNK-006 equal or reversed bounds", () => {
    // OQ: how the failure shows is not specified. Pin: it throws, or returns a rank inside [a, b].
    for (const [a, b] of [
      ["m", "m"],
      ["b", "a"],
    ] as const) {
      let r: string | undefined;
      try {
        r = rankBetween(a, b);
      } catch {
        r = undefined;
      }
      if (r !== undefined) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        expect(lo <= r && r <= hi).toBe(true);
      }
    }
  });

  test("TC-RNK-010 open-end steps count six digits and keep leading digits", () => {
    expect(rankBetween(null, null)).toBe("i");
    expect(rankBetween(null, "i")).toBe("hzzzzz");
    expect(rankBetween("i", null)).toBe("i00001");
    expect(rankBetween(null, "hzzzzz")).toBe("hzzzzy");
    expect(rankBetween(null, "00001")).toBe("00000zzzzz");
    expect(rankBetween("z", null)).toBe("z000001");
  });

  test("TC-RNK-011 100,000 steps at an end stay short and strictly beyond the last", () => {
    const run = (start: string | null, top: boolean) => {
      const bound = start === null ? 6 : start.length + 6;
      let last = start;
      let maxLength = 0;
      const failures: string[] = [];
      for (let i = 0; i < 100_000; i++) {
        const r = top ? rankBetween(null, last) : rankBetween(last, null);
        if (!/^[0-9a-z]+$/.test(r))
          failures.push(`step ${i}: ${r} is not base-36`);
        if (r.endsWith("0")) failures.push(`step ${i}: ${r} ends in 0`);
        if (r.length > bound)
          failures.push(`step ${i}: ${r.length} characters exceeds ${bound}`);
        if (last !== null && !(top ? r < last : r > last))
          failures.push(`step ${i}: ${r} is not beyond ${last}`);
        maxLength = Math.max(maxLength, r.length);
        last = r;
      }
      expect(failures.slice(0, 5)).toEqual([]);
      expect(maxLength).toBeLessThanOrEqual(bound);
    };
    run(null, true);
    run(null, false);
    run(`${"0".repeat(40)}1`, true);
    run(`${"z".repeat(40)}i`, false);
  });
});
