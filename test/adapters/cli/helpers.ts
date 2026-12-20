// Thin wrapper over the shared helpers of test/support (plan §1.2), so the
// assumptions about their shapes live in one place:
//   tmpKbHome() -> { env, dir }   (env: KB_HOME/HOME/XDG_* pointed at temp paths)
//   seedF1/2/3() -> the same shape, with a seeded store
//   runCli(args, { env, tty, stdin }) -> { stdout, stderr, exit }
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCli } from "../../support/index.ts";
import { tmpDirTracked } from "../../support/tmp.ts";

export type Home = { env: Record<string, string>; dir: string };
export type Out = { stdout: string; stderr: string; exit: number };
export type Opts = {
  env?: Record<string, string | undefined>;
  tty?: boolean;
  stdin?: string;
};

/** Runs the CLI against a home; piped (no terminal) unless `tty: true`. */
export const kb = (home: Home, args: string[], opts: Opts = {}): Promise<Out> =>
  runCli(args, {
    env: { ...home.env, ...opts.env },
    tty: opts.tty ?? false,
    stdin: opts.stdin,
  });

export const json = (s: string): any => JSON.parse(s);
export const errOf = (r: Out): any => JSON.parse(r.stderr);

export const tmpDir = (): string => tmpDirTracked("kb-cli-test-");

export const writeTmp = (name: string, text: string): string => {
  const p = join(tmpDir(), name);
  writeFileSync(p, text);
  return p;
};
