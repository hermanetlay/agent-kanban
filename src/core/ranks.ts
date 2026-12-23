// Fractional-index ranks (RFC-0002 section 4, FR9).
// Ranks are base-36 strings compared byte by byte. They never end in "0",
// so there is always room for another rank between neighbours.

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const ZERO = DIGITS[0] as string;
const RADIX = DIGITS.length;
const FIRST = DIGITS[RADIX / 2] as string;
const WIDTH = 6;

/** The digit at `i`, or 0 past the end: "i" and "i0" are the same number. */
const digit = (rank: string, i: number): number =>
  DIGITS.indexOf(rank[i] ?? ZERO);

const halfway = (low: number, high: number): string =>
  DIGITS[Math.floor((low + high) / 2)] as string;

/** A short rank between two others, close to the middle of the gap. */
const between = (a: string, b: string): string => {
  if (a >= b) {
    throw new Error(`rankBetween: bounds out of order (${a} >= ${b})`);
  }
  let n = 0;
  while ((a[n] ?? ZERO) === b[n]) n++;
  const shared = b.slice(0, n);
  const low = digit(a, n);
  const high = digit(b, n);
  if (high - low > 1) return shared + halfway(low, high);
  if (b.length > n + 1) return shared + b[n];
  // No digit fits here. Keep the lower one and go halfway up from what follows it in `a`.
  let end = n + 1;
  while (digit(a, end) === RADIX - 1) end++;
  return (
    shared + DIGITS[low] + a.slice(n + 1, end) + halfway(digit(a, end), RADIX)
  );
};

/**
 * One small step past the rank at an open end. It keeps the leading digits that
 * are used up (0s going down, zs going up) and counts in the six after them, so
 * ranks there stay short. A step that would end in 0 goes one further.
 */
const step = (end: string, by: 1 | -1): string => {
  const [used] = end.match(by === 1 ? /^z*/ : /^0*/) as RegExpMatchArray;
  const rest = end.slice(used.length, used.length + WIDTH).padEnd(WIDTH, ZERO);
  let value = Number.parseInt(rest, RADIX) + by;
  if (value % RADIX === 0) value += by;
  return used + value.toString(RADIX).padStart(WIDTH, ZERO);
};

/** Fractional-index rank strictly between `a` and `b` (RFC-0002 §4). */
export const rankBetween = (a: string | null, b: string | null): string => {
  if (a === null) return b === null ? FIRST : step(b, -1);
  return b === null ? step(a, 1) : between(a, b);
};
