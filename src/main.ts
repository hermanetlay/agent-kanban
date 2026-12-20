#!/usr/bin/env bun
import { run } from "./adapters/cli/index.ts";

// First read() returns all of stdin, the next returns null. Nothing is read before.
const lazyStdin = () => {
  let done = false;
  return {
    read: (): string | null => {
      if (done) return null;
      done = true;
      return require("node:fs").readFileSync(0, "utf8");
    },
  };
};

const code = await run(process.argv.slice(2), {
  stdout: (t) => {
    process.stdout.write(t);
  },
  stderr: (t) => {
    process.stderr.write(t);
  },
  tty: process.stdout.isTTY === true,
  stdin: lazyStdin(),
  env: process.env,
});
process.exit(code);
