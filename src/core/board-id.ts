import { NotImplemented } from "./not-implemented.ts";

/** Uppercase initials of the words in `name`, at most 5 (FR3a). Phase 2 implements. */
export const boardIdLetters = (_name: string): string => {
  throw new NotImplemented("board-id.boardIdLetters");
};

/** Next board id for `name` given existing `{prefix, last_number}` counters. Phase 2 implements. */
export const boardIdFor = (
  _name: string,
  _existing: { prefix: string; last_number: number }[],
): string => {
  throw new NotImplemented("board-id.boardIdFor");
};
