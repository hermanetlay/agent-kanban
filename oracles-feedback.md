# Oracles feedback log

- **21:33, installing.** `bun add -d @tanstack/oracles@latest` pulled in `vitest` and `fast-check` as peers without listing them in `package.json`. problems.md ("Installs") describes this for npm only; mentioning Bun would help.
- **21:35, probing** (oracles-explore, step 3). The skill says to run probes with `node`. This repository runs only on Bun (`bun:sqlite`), so probes run with `bun run`. A line for Bun-only repositories would help.
- **21:46, installing** (oracles-setup, step 2). Bun had resolved the unlisted `vitest` peer to 5.1.2, so an explicit `vitest@^4.1` was needed, as the skill says. No mention of what to do when a peer install already brought in another major.
- **21:47, running** (oracles-setup, step 7). Nothing says whether `oracle-gaps` works on Bun. It does: `bun --bun node_modules/@tanstack/oracles/oracle-gaps/index.mjs ...` ran a pilot that uses `bun:sqlite`. Under Node the same file cannot load `bun:sqlite`. Worth documenting.
- **21:55, gap check** (oracles-design, step 8). Mutants of `return fail(...)`, where `fail` always throws, are reported as `unreached` although an oracle history runs that line (for example `src/core/markdown.ts`, the "invalid double-quoted text" line). The directive then asks for a history that already exists.
- **21:55, gap check.** With a failing baseline, one `blocked` line per failing test is printed twice, which buries the one counterexample. Grouping them by law would help.
- **21:57, gap check** (oracles-explore, step 5). The skill says to simplify redundant production code to close gaps, but its "What you change" section allows only the smallest fix for a confirmed bug. I stopped and asked the developer.
- **22:02, lint** (oracles-setup, step 3). Adding `vitest` to `package.json` makes Biome turn on its test rules for the whole repository, which reported `noExportsInTest` in two existing Bun test files. Setup only covers ESLint and xo.
- **22:21, gap check.** `return yield* Effect.fail(...)` → `undefined` in Effect generators is reported as `unreached` at four places in `src/core/tickets.ts` (the `id`, `rev` and two "must be a string" refusals). Making the same changes by hand fails 6, 14, 4 and 6 oracle tests, so the histories do run those lines.
- **22:24, gap check.** Two gap checks at the same time on one Mac (one per source file) reported up to three mutants of `validateBody` as `timeout`. Run alone, all three are killed. The inputs are 64 KiB strings. A note that a `timeout` under load should be rerun alone would help.
- **22:49, CI** (oracles-setup, step 3 and step 7). `oracle-gaps --no-mutants` exits 0 when an oracle fails ("done completed", provisional). I had used it as the `test:oracles` script, so a CI job would always have been green. The guide says "use it instead of running Vitest" and should say that CI needs Vitest, or the command needs a failing exit code.
- **22:50, random seed.** The random-seed histories found a real bug (a raw U+0000 in an exported title) in about 1 of 20 runs, after the fixed-seed gap checks were clean.

## 2026-12-23, closing gaps in `src/core/ranks.ts` (0.0.8)

- **What I was doing:** `oracle-gaps start --package . --seed 1 --source src/core/ranks.ts`.
- **What happened:** the gap on `value % RADIX === 0` → `!==` came back `not-judged`. The same change made by hand fails 4 of the 58 tests in `ranks.oracle.ts`. Two changes that make a `while` loop run forever came back `indeterminate`.
- **What would help:** run the tests of the file that owns the code first. Here 566 tests of another oracle, which only reaches it through its call tree, come before them. For an endless loop, say so in the gap line.

## 2026-12-23, gap check of `src/core/query.ts`: passing runs reported as kills (0.0.8, on Bun)

- **What I was doing:** `oracle-gaps start --package . --seed 1 --source src/core/query.ts`.
- **What happened:** 75 of 333 changes were `killed` by the built-in law `no progress`, and are not listed as gaps. One is `title: row.title` dropped from the result; made by hand, the paging oracle passes, and with the title set to an empty text all 716 oracle tests pass. I made every such change of this report and of one `ranks.ts` report by hand and ran the owning oracle: 70 of 78 pass. The `tickets.ts` report has the same: 9 of 12 pass.
- **Likely cause:** a copy that is idle for 500 ms (`IDLE_MS` in `check.mjs`) is cut, and the cut counts as a kill. The 75 copies were cut after 8 to 10 seconds; kills by a real law took under half a second.
- **What would help:** print the number of `no progress` kills in the `done` line, or list them as gaps. Now only `results.json` shows them, so a clean report can hide them.
- **Known upstream:** TanStack/oracles issues 148 and 149, both open. 0.0.9 changes only documents. Until it is fixed, `bun run recheck-gaps <report folder>` repeats each doubtful change here.
