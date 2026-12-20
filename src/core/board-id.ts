/**
 * Uppercase initials of the words in `name`, at most 5 (FR3a).
 * Digit words are skipped and collection continues, so "One 2 Three Four Five Six"
 * gives "OTFFS" (plan pseudocode: drop digit words, then take at most 5). OQ-3's
 * prose "first five words" could be read as "OTFF"; tests and plan agree on this.
 */
export const boardIdLetters = (name: string): string => {
  const words = name.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 0);
  const letters: string[] = [];
  for (const word of words) {
    if (/^[0-9]/.test(word)) continue;
    letters.push(word[0]?.toUpperCase() ?? "");
    if (letters.length === 5) break;
  }
  return letters.join("");
};

/**
 * Next board id for `name` given existing `{prefix, last_number}` counters.
 * Callers must validate the board name first: names with no letter initials
 * (for example "2024") are rejected by Boards (OQ-3), because this would give "1".
 */
export const boardIdFor = (
  name: string,
  existing: { prefix: string; last_number: number }[],
): string => {
  const prefix = boardIdLetters(name);
  let last = 0;
  for (const row of existing) {
    if (row.prefix === prefix && row.last_number > last) last = row.last_number;
  }
  return `${prefix}${last + 1}`;
};
