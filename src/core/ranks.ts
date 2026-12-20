import { NotImplemented } from "./not-implemented.ts";

/** Fractional-index rank strictly between `a` and `b` (RFC-0002 §4). Phase 2 implements. */
export const rankBetween = (_a: string | null, _b: string | null): string => {
  throw new NotImplemented("ranks.rankBetween");
};

/** `ranks.length` evenly spaced ranks in the same order (RFC-0002 §4). Phase 2 implements. */
export const evenRerank = (_ranks: string[]): string[] => {
  throw new NotImplemented("ranks.evenRerank");
};
