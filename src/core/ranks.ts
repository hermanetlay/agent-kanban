// Fractional-index ranks (RFC-0002 section 4, FR9).
// Ranks are base-36 strings compared byte by byte. They never end in "0",
// so there is always room for another rank between neighbours.

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const ZERO = DIGITS[0] as string;
const RADIX = DIGITS.length;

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

/** Fractional-index rank strictly between `a` and `b` (RFC-0002 §4). */
export const rankBetween = (a: string | null, b: string | null): string => {
  if (a !== null && b !== null && a >= b) {
    throw new Error(`rankBetween: bounds out of order (${a} >= ${b})`);
  }
  if (a === null && b === null) return midpoint("", undefined);
  if (a === null) return midpoint("", b ?? undefined);
  if (b === null) return midpoint(a, undefined);
  return midpoint(a, b);
};

// 35 non-zero digits, so a fixed-width rank never ends in "0".
const NONZERO_DIGITS = "123456789abcdefghijklmnopqrstuvwxyz";

const encodeFixed = (value: number, width: number): string => {
  const chars: string[] = [];
  let n = value;
  for (let i = 0; i < width; i++) {
    chars.push(NONZERO_DIGITS[n % NONZERO_DIGITS.length] as string);
    n = Math.floor(n / NONZERO_DIGITS.length);
  }
  return chars.reverse().join("");
};

/** `ranks.length` evenly spaced ranks in the same order (RFC-0002 §4). */
export const evenRerank = (ranks: string[]): string[] => {
  const n = ranks.length;
  if (n === 0) return [];
  let width = 1;
  let total = NONZERO_DIGITS.length;
  while (total < n) {
    width++;
    total *= NONZERO_DIGITS.length;
  }
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const value = Math.floor(((i + 0.5) * total) / n);
    out.push(encodeFixed(Math.min(total - 1, value), width));
  }
  return out;
};
