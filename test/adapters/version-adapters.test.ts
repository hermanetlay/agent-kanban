import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  dbSnapshot,
  Handle,
  rawSql,
  runCli,
  seedF2,
  withCore,
  withMcp,
} from "../support/index.ts";

describe("version check in the adapters", () => {
  test("TC-VER-008 The CLI and MCP report it", () =>
    withCore(
      Effect.gen(function* () {
        yield* seedF2();
        yield* rawSql("PRAGMA user_version = 0");
        const kb = (yield* Handle).kb;
        const before = yield* dbSnapshot();

        const cli = yield* Effect.promise(() =>
          runCli(["board", "list"], { tty: false, home: kb }),
        );
        expect(cli.exit).toBe(30);
        expect(JSON.parse(cli.stderr).code).toBe("schema_outdated");

        yield* Effect.promise(() =>
          withMcp({ home: kb }, async (mcp) => {
            const res = await mcp.callTool("list_tickets", {
              board: "LPF1",
            });
            expect(res.isError).toBe(true);
            expect(JSON.stringify(res.content)).toContain("schema_outdated");
          }),
        );

        expect(yield* dbSnapshot()).toEqual(before);
      }),
    ));
});
