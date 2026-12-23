#!/usr/bin/env bun
import { BunRuntime, BunStdio } from "@effect/platform-bun";
import { Effect } from "effect";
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

// `kb mcp`, with nothing after it, serves MCP on stdio; `run` answers any other words.
// main.ts is the only file that knows both adapters.
if (process.argv[2] === "mcp" && process.argv.length === 3) {
  const { runStdio } = await import("./adapters/mcp/index.ts");
  runStdio({ env: process.env }).pipe(
    Effect.provide(BunStdio.layer),
    BunRuntime.runMain,
  );
} else {
  await runCli();
}

async function runCli(): Promise<never> {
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
}
