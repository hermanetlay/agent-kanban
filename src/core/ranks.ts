// Fractional-index ranks (RFC-0002 section 4, FR9).
// Ranks are base-36 strings compared byte by byte. They never end in "0",
// so there is always room for another rank between neighbours.

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const ZERO = DIGITS[0] as string;
const RADIX = DIGITS.length;
const WIDTH = 6;

const midpoint = (a: string, b: string | undefined): string => {
  if (b !== undefined && a >= b) {
    throw new Error(`rankBetween: bounds out of order (${a} >= ${b})`);
  }
  if (b !== undefined && b !== "") {
    // Remove the longest common prefix, padding the shorter side with zeros.
    let n = 0;
    while ((a[n] ?? ZERO) === b[n]) n++;
    if (n > 0) {
      return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
  }
  const digitA = a !== "" ? DIGITS.indexOf(a[0] as string) : 0;
  const digitB =
    b !== undefined && b !== "" ? DIGITS.indexOf(b[0] as string) : RADIX;
  if (digitB - digitA > 1) {
    const midDigit = Math.floor((digitA + digitB) / 2);
    return DIGITS[midDigit] as string;
  }
  if (b !== undefined && b.length > 1) {
    return b.slice(0, 1);
  }
  return DIGITS[digitA] + midpoint(a.slice(1), undefined);
};

/**
 * One open-end step: keep the bound's leading zeros (or zs), count the next
 * six digits, and move one step in the same direction. A rank never ends in 0,
 * so a step that would land on one takes another step.
 */
const step = (end: string, by: 1 | -1): string => {
  const used = (end.match(by < 0 ? /^0*/ : /^z*/) as RegExpMatchArray)[0];
  const rest = end.slice(used.length, used.length + WIDTH).padEnd(WIDTH, ZERO);
  let value = Number.parseInt(rest, RADIX) + by;
  if (value % RADIX === 0) value += by;
  return used + value.toString(RADIX).padStart(WIDTH, ZERO);
};

/** Fractional-index rank strictly between `a` and `b` (RFC-0002 §4). */
export const rankBetween = (a: string | null, b: string | null): string => {
  if (a === null && b === null) return midpoint("", undefined);
  if (a === null) return step(b as string, -1);
  if (b === null) return step(a, 1);
  return midpoint(a, b);
};
