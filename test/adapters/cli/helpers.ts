// Thin wrapper over the shared helpers of test/support (plan §1.2), so the
// assumptions about their shapes live in one place:
//   tmpKbHome() -> KbHome { home, file, xdgData, xdgConfig, configFile, restore }
//   cliHome(seed?) -> Promise<KbHome>: a fresh home seeded under withCore
//   seedF1/2/3() -> Effects that need Handle; pass them to cliHome()
//   runCli(args, { home, env, tty, stdin }) -> { stdout, stderr, exit }
//   rawSqlAt(home, sql, params?) / storeSnapshot(home) / storeDbSnapshot(home)
//     -> async reads on the home's file without needing withCore
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KbHome } from "../../support/index.ts";
import { runCli } from "../../support/index.ts";
import { tmpDirTracked } from "../../support/tmp.ts";

export type Home = KbHome;
export type Out = { stdout: string; stderr: string; exit: number };
export type Opts = {
  env?: Record<string, string | undefined>;
  tty?: boolean;
  stdin?: string;
  stdinSpy?: { read: (size?: number) => string | null };
};

export {
  cliHome,
  rawSqlAt,
  type StdinReader,
  storeDbSnapshot,
  storeSnapshot,
} from "../../support/index.ts";

/** Runs the CLI against `home`; piped (no terminal) unless `tty: true`. */
export const kb = (
  home: KbHome,
  args: string[],
  opts: Opts = {},
): Promise<Out> =>
  runCli(args, {
    home,
    env: opts.env,
    tty: opts.tty ?? false,
    ...(opts.stdin !== undefined ? { stdin: opts.stdin } : {}),
    ...(opts.stdinSpy !== undefined ? { stdinSpy: opts.stdinSpy } : {}),
  });

// biome-ignore lint/suspicious/noExplicitAny: test JSON payloads are inspected loosely
export const json = (s: string): any => JSON.parse(s);
// biome-ignore lint/suspicious/noExplicitAny: test JSON payloads are inspected loosely
export const errOf = (r: Out): any => JSON.parse(r.stderr);

export const tmpDir = (): string => tmpDirTracked("kb-cli-test-");

export const writeTmp = (name: string, text: string): string => {
  const p = join(tmpDir(), name);
  writeFileSync(p, text);
  return p;
};
