# CI workflow

The only workflow is `.github/workflows/ci.yml` (name: `ci`). It is a check, not a release or deploy.

**Triggers:** every push to `main` and every pull request.

**Jobs:** `check` (Ubuntu), `oracles` (Ubuntu) and `sqlite-macos` (macOS). They run in parallel. All use Bun 1.4.5; `check` also uses Node 24. In `check` and `sqlite-macos`, checkout uses `fetch-depth: 0` because the contract version check compares against the last release tag.

## Job `check`

Steps run in this order. Each step's dependency comes before it: `sqlite:build` before `db:dev`, `db:dev` before the generated-queries check, the contract checks before the tests.

| Step                                | What it does                                                                                                                                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun install --frozen-lockfile`     | Installs dependencies exactly as pinned in the lockfile. Fails if `package.json` and the lockfile disagree.                                                                                                                                     |
| `bun run typecheck`                 | Runs `tsc --noEmit`. Type-checks the repo and writes no output files.                                                                                                                                                                           |
| `bun run sqlite:build`              | Builds the pinned SQLite library (`scripts/sqlite-build.ts`). The app and the dev database use it instead of the system SQLite, so every environment behaves the same.                                                                          |
| `bun run db:dev`                    | Deletes and rebuilds `.dev/kb.sqlite` by applying all migrations (`scripts/db-dev.ts`). The code generator reads this database for its schema. It is destructive: anything in that file is wiped.                                               |
| `bun run lint`                      | Runs `lint:biome` (`biome check .`, style and lint rules), then `lint:sql` (`scripts/check-queries-lint.ts`, a custom check of the SQL query files).                                                                                            |
| `scripts/check-migration-files.ts`  | Static rules for migration files (TC-DATA-022, RFC-0002 §6), such as naming and allowed content.                                                                                                                                                |
| `scripts/check-migration-hashes.ts` | Shipped migrations are never edited (TC-DATA-026). `migrations/released.json` stores each released file's sha256. A changed or deleted released file fails, naming it. New unreleased files are allowed.                                        |
| `scripts/check-generated.ts`        | Generated query types are committed and stable (TC-DATA-030). Runs `reylo generate` twice, hashes `src/queries/generated.ts` after each run, then runs `git diff --exit-code`. Fails if SQL changed and the generated file was not regenerated. |
| `scripts/check-contract.ts`         | The JSON Schema generated from the client's operation table equals the checked-in files in `contract/` (TC-CON-007).                                                                                                                            |
| `scripts/check-contract-version.ts` | `contractVersion` is bumped for a removal or a changed meaning, and not for an optional addition or a new operation (TC-CON-013, RFC-0004 §7). Compares `contract/*.json` at the last release tag with the working tree.                        |
| `bun test`                          | Runs the test suite.                                                                                                                                                                                                                            |
| `scripts/check-release-build.ts`    | Builds the compiled executable and checks the test-only fault-injection hook is absent from it (TC-CONC-015). Also checks a write behaves normally when a fault variable is set.                                                                |
| `scripts/check-sqlite-build.ts`     | `sqlite:build` verifies the hash and builds with the right options (TC-REL-001). Runs in a temp project. Skips without a C compiler or network access, and skips on non-macOS systems.                                                          |

## Job `oracles`

Runs three steps: `bun install --frozen-lockfile`, `bun run typecheck:oracles` and `bun run test:oracles`. The oracles in `test/oracles/` check the design rules on generated tickets and files. `bun test` does not run them. The gap check (`bun run oracle-gaps`) is not part of CI; run it by hand after changing an oracle or the code it owns.

## Job `sqlite-macos`

Runs four steps: `bun install --frozen-lockfile`, `bun run sqlite:build`, `scripts/check-sqlite-build.ts` and `scripts/check-executable-sqlite.ts`. The check scripts skip themselves outside macOS, so this job is the only place they fully run.

`check-executable-sqlite.ts` builds `dist/kb`, runs it with `KB_SQLITE_LIB` unset and an empty cache, and checks that it opens a database, that the embedded library was extracted to the cache with the pinned version in its name, that the copy is the pinned version and signed, and that a second run reuses it.

## Running a step locally

The `bun run <name>` steps are scripts in `package.json`. The check steps are run as `bun run scripts/<file>.ts`.
