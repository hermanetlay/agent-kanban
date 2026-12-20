import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);
const sup = () => load("../support/index.ts");

// TC-CON-002: one case per error an operation can return (source section for TC-CON-002).
const ERROR_CASES: {
  operation: string;
  input: Record<string, unknown>;
  code: string;
  exit: number;
  hint?: RegExp; // TC-CON-010 next-step wording
  fields?: string[];
}[] = [
  {
    operation: "createBoard",
    input: { name: "Learning Platform FE" },
    code: "board_exists",
    exit: 4,
    fields: ["board_id"],
    hint: /rename|existing|use/i,
  },
  {
    operation: "getTicket",
    input: { id: "LPF1-99" },
    code: "ticket_not_found",
    exit: 11,
    fields: ["id"],
  },
  {
    operation: "listTickets",
    input: { board: "NOPE" },
    code: "board_not_found",
    exit: 10,
    fields: ["boards"],
  },
  {
    operation: "listTickets",
    input: {},
    code: "board_required",
    exit: 3,
    fields: ["boards"],
    hint: /board/i,
  },
  {
    operation: "claimTicket",
    input: { id: "LPF1-2", holder: "agent-b" },
    code: "already_claimed",
    exit: 20,
    fields: ["holder", "claimed_at", "stale"],
    hint: /force|release|stale/i,
  },
  {
    operation: "releaseTicket",
    input: { id: "LPF1-2", holder: "agent-b" },
    code: "not_claim_holder",
    exit: 21,
    fields: ["holder"],
    hint: /force/i,
  },
  {
    operation: "mergeTags",
    input: { tags: ["x"], into: "y", board: "LPF1" },
    code: "tag_in_use",
    exit: 23,
    fields: ["tickets"],
    hint: /release|merge/i,
  },
  {
    operation: "updateFromMarkdown",
    input: { id: "LPF1-1", text: "stale" },
    code: "ticket_changed",
    exit: 24,
    fields: ["expected_rev", "current_rev"],
    hint: /force|export/i,
  },
  {
    operation: "linkTickets",
    input: { from: "LPF1-1", type: "blocks", to: "LPF1-1" },
    code: "invalid_input",
    exit: 2,
  },
];

// Setup that puts the store in the state each case needs.
const prepare = async (core: any, c: (typeof ERROR_CASES)[number]) => {
  const { claimAs } = await sup();
  if (c.code === "already_claimed" || c.code === "not_claim_holder") {
    await claimAs("LPF1-2", "agent-a");
  }
  if (c.code === "board_required")
    await core.client.createBoard({ name: "Ops Team" });
};

describe("contract errors", () => {
  test.each(ERROR_CASES)("TC-CON-002 $operation returns $code", async (c) => {
    const { withCore, seedF2, expectError } = await sup();
    await withCore(async (core: any) => {
      await seedF2();
      await prepare(core, c);
      const err = await expectError(
        core.client[c.operation](c.input),
        c.code,
        c.exit,
      );
      for (const f of c.fields ?? []) expect(err).toHaveProperty(f);
    });
  });

  test("TC-CON-002 every error in each operation's error Schema has a case", async () => {
    const client = await load("../../src/client/index.ts");
    const covered = new Set(ERROR_CASES.map((c) => `${c.operation}:${c.code}`));
    const missing: string[] = [];
    for (const op of client.operations) {
      for (const code of client.errorCodesOf(op)) {
        if (
          [
            "schema_outdated",
            "schema_too_new",
            "db_busy",
            "db_corrupt",
          ].includes(code)
        )
          continue;
        if (!covered.has(`${op.name}:${code}`))
          missing.push(`${op.name}:${code}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test.each([
    [0, "schema_outdated", 30],
    [2, "schema_too_new", 31],
  ])(
    "TC-CON-003 the version check comes first on every operation (user_version %i)",
    async (version, code, exit) => {
      const { withCore, seedF2, rawSql, expectError } = await sup();
      const client = await load("../../src/client/index.ts");
      const inputs = await load("./inputs.ts");
      await withCore(async (core: any) => {
        await seedF2();
        await rawSql(`PRAGMA user_version = ${version}`);
        for (const op of client.operations) {
          if (op.name === "schemaStatus") continue;
          await expectError(
            core.client[op.name](inputs.valid[op.name]),
            code,
            exit,
          );
        }
      });
    },
  );

  test.each(ERROR_CASES.filter((c) => c.hint))(
    "TC-CON-010 $code names what the caller can do",
    async (c) => {
      const { withCore, seedF3, expectError } = await sup();
      await withCore(async (core: any) => {
        await seedF3();
        await prepare(core, c);
        const err = await expectError(
          core.client[c.operation](c.input),
          c.code,
          c.exit,
        );
        for (const f of c.fields ?? []) expect(err).toHaveProperty(f);
        expect(String(err.message)).toMatch(c.hint as RegExp);
      });
    },
  );

  test("TC-CON-011 An unexpected error is exit 1 with no code", async () => {
    const { runCli, withMcp, dyingClientLayer } = await sup();
    const cli = await runCli(["board", "list"], {
      client: dyingClientLayer,
      tty: false,
    });
    expect(cli.exit).toBe(1);
    expect(cli.stderr.length).toBeGreaterThan(0);
    expect(cli.stderr).not.toMatch(/"code"/);
    await withMcp({ client: dyingClientLayer }, async (mcp: any) => {
      const res = await mcp.callTool("list_tickets", {});
      expect(res.isError).toBe(true);
      expect(JSON.stringify(res.content)).not.toMatch(/"code"/);
    });
  });
});
