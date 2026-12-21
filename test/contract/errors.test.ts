// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";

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
    operation: "deleteTag",
    input: { tag: "x", replace_with: "y", board: "LPF1" },
    code: "tag_in_use",
    exit: 23,
    fields: ["tickets"],
    hint: /release|delete/i,
  },
  {
    operation: "deleteTag",
    input: { tag: "nope", board: "LPF1" },
    code: "tag_not_found",
    exit: 14,
    fields: ["tag"],
  },
  {
    operation: "deleteTag",
    input: { tag: "x", replace_with: "x", board: "LPF1" },
    code: "invalid_input",
    exit: 2,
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

type ErrorCase = (typeof ERROR_CASES)[number];

// Setup that puts the store in the state each case needs. Returns the input to
// pass to the operation (the ticket_changed text depends on the current ticket).
const prepare = (client: any, c: ErrorCase) =>
  Effect.gen(function* () {
    if (c.code === "already_claimed" || c.code === "not_claim_holder") {
      yield* client.claimTicket({ id: "LPF1-2", holder: "agent-a" });
    }
    if (c.operation === "deleteTag" && c.code === "tag_in_use") {
      yield* client.updateTicket({ id: "LPF1-1", tags_add: ["x"] });
      yield* client.updateTicket({ id: "LPF1-3", tags_add: ["y"] });
      yield* client.claimTicket({ id: "LPF1-1", holder: "agent-a" });
    }
    if (c.operation === "deleteTag" && c.code === "invalid_input") {
      yield* client.updateTicket({ id: "LPF1-1", tags_add: ["x"] });
    }
    if (c.operation === "updateFromMarkdown" && c.code === "ticket_changed") {
      // Export the current text (rev 1), then let an agent edit the ticket so
      // the exported text is stale when imported back.
      const text = yield* client.exportTicket({ id: "LPF1-1" });
      yield* client.updateTicket({ id: "LPF1-1", title: "Changed" });
      return { ...c.input, text };
    }
    return c.input;
  });

const operationNames = (operations: any): string[] =>
  Array.isArray(operations)
    ? operations.map((op: any) => (typeof op === "string" ? op : op.name))
    : Object.keys(operations ?? {});

describe("contract errors", () => {
  test.each(ERROR_CASES)("TC-CON-002 $operation returns $code", async (c) => {
    const { withCore, seedF2, expectError } = await sup();
    const { KanbanClient } = await load("../../src/client/index.ts");
    if (!KanbanClient) throw new Error("KanbanClient is not built yet");
    await withCore(
      Effect.gen(function* () {
        yield* seedF2();
        const client = (yield* KanbanClient) as any;
        const input = yield* prepare(client, c);
        const err = yield* expectError(
          client[c.operation](input),
          c.code,
          c.exit,
        );
        for (const f of c.fields ?? []) expect(err).toHaveProperty(f);
      }).pipe(Effect.provide(KanbanClient.local)),
    );
  });

  test("TC-CON-002 every error in each operation's error Schema has a case", async () => {
    const client = await load("../../src/client/index.ts");
    const covered = new Set(ERROR_CASES.map((c) => `${c.operation}:${c.code}`));
    const missing: string[] = [];
    const entries: [string, any][] = Array.isArray(client.operations)
      ? client.operations.map((op: any) => [op.name, op])
      : Object.entries(client.operations ?? {});
    for (const [name, op] of entries) {
      const codes: string[] =
        typeof client.errorCodesOf === "function"
          ? client.errorCodesOf(op)
          : (op.errors ?? []);
      for (const code of codes) {
        if (
          [
            "schema_outdated",
            "schema_too_new",
            "db_busy",
            "db_corrupt",
          ].includes(code)
        )
          continue;
        if (!covered.has(`${name}:${code}`)) missing.push(`${name}:${code}`);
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
      const { KanbanClient } = await load("../../src/client/index.ts");
      if (!KanbanClient) throw new Error("KanbanClient is not built yet");
      const inputs = await load("./inputs.ts");
      await withCore(
        Effect.gen(function* () {
          yield* seedF2();
          yield* rawSql(`PRAGMA user_version = ${version}`);
          const client = (yield* KanbanClient) as any;
          for (const name of operationNames(KanbanClient.operations)) {
            if (name === "schemaStatus") continue;
            const spec = inputs.valid[name] ?? {};
            const call = client[name];
            const eff = spec.input === undefined ? call() : call(spec.input);
            yield* expectError(eff, code, exit);
          }
        }).pipe(Effect.provide(KanbanClient.local)),
      );
    },
  );

  test.each(ERROR_CASES.filter((c) => c.hint))(
    "TC-CON-010 $code names what the caller can do",
    async (c) => {
      const { withCore, seedF3, expectError } = await sup();
      const { KanbanClient } = await load("../../src/client/index.ts");
      if (!KanbanClient) throw new Error("KanbanClient is not built yet");
      await withCore(
        Effect.gen(function* () {
          yield* seedF3();
          const client = (yield* KanbanClient) as any;
          const input = yield* prepare(client, c);
          const err = yield* expectError(
            client[c.operation](input),
            c.code,
            c.exit,
          );
          for (const f of c.fields ?? []) expect(err).toHaveProperty(f);
          expect(String(err.message)).toMatch(c.hint as RegExp);
        }).pipe(Effect.provide(KanbanClient.local)),
      );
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
