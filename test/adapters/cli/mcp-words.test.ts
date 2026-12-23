// `kb mcp` starts the server only when nothing stands after it.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const main = join(import.meta.dir, "../../../src/main.ts");
const HELLO = `${JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  },
})}\n`;

const kb = async (...args: string[]) => {
  const home = mkdtempSync(join(tmpdir(), "kb-mcp-words-"));
  try {
    const child = Bun.spawn(["bun", main, ...args], {
      env: { PATH: process.env.PATH, HOME: home, KB_HOME: home },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    child.stdin.write(HELLO);
    await child.stdin.flush();
    const reader = child.stdout.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    child.stdin.end();
    const stderr = await new Response(child.stderr).text();
    return { first, stderr, exit: await child.exited };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
};

describe("kb mcp", () => {
  test("alone, it answers MCP on stdio", async () => {
    expect(JSON.parse((await kb("mcp")).first).result.serverInfo).toBeDefined();
  });

  test("with a flag, it says where the board and holder come from", async () => {
    const { first, stderr, exit } = await kb("mcp", "--board", "A1");
    expect({ first, exit }).toEqual({ first: "", exit: 2 });
    expect(JSON.parse(stderr)).toMatchObject({
      code: "invalid_input",
      message: "kb mcp takes no flags. Set KB_BOARD and KB_AGENT instead.",
    });
  });
});
