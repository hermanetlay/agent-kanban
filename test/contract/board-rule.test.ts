import { describe, expect, test } from "bun:test";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);
const sup = () => load("../support/index.ts");

// Operations that take a board, with minimal valid input and no board (RFC-0004 section 4).
const BOARD_OPS: [string, Record<string, unknown>][] = [
  ["releaseBoardClaims", { holder: "agent-a" }],
  ["addColumn", { name: "qa" }],
  ["renameColumn", { column: "todo", name: "to-do" }],
  ["reorderColumn", { column: "todo", position: 0 }],
  ["setColumnFlags", { column: "todo", done: false }],
  ["removeColumn", { column: "todo", move_to: "backlog" }],
  ["listRelTypes", {}],
  ["addRelType", { name: "relates" }],
  ["removeRelType", { name: "blocks" }],
  ["listTickets", {}],
  ["createTicket", { title: "x" }],
  ["nextTicket", {}],
  ["listTags", {}],
  ["mergeTags", { tags: ["a"], into: "b" }],
  ["renameTag", { old: "a", new: "b" }],
  ["createFromMarkdown", { text: "# x" }],
];

describe("board rule", () => {
  test.each(BOARD_OPS)(
    "TC-CON-012 %s without a board is board_required (exit 3)",
    async (op, input) => {
      const { withCore, seedF3, expectError } = await sup();
      await withCore(async (core: any) => {
        await seedF3();
        await expectError(core.client[op](input), "board_required", 3);
      });
    },
  );

  test("TC-CON-012 ticketTemplate with no board returns a template", async () => {
    const { withCore, seedF3 } = await sup();
    await withCore(async (core: any) => {
      await seedF3();
      const text = await core.client.ticketTemplate({});
      expect(typeof text).toBe("string");
      expect(text.length).toBeGreaterThan(0);
    });
  });
});
