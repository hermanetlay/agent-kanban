import { describe, expect, test } from "bun:test";
import { Effect } from "effect";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
const load = (p: string): Promise<any> => import(p);
const sup = () => load("../support/index.ts");

// Operations that take a board, with minimal valid input and no board (RFC-0004 section 4).
const BOARD_OPS: [string, Record<string, unknown>][] = [
  ["releaseBoardClaims", { holder: "agent-a" }],
  ["addColumn", { name: "qa" }],
  ["renameColumn", { column: "todo", name: "to-do" }],
  ["reorderColumn", { column: "todo", position: 0 }],
  ["setColumnFlags", { column: "todo", auto_release: false }],
  ["removeColumn", { column: "todo", move_to: "backlog" }],
  ["listRelTypes", {}],
  [
    "addRelType",
    { id: "causes", name: "causes", inverse: "caused-by", blocking: false },
  ],
  ["removeRelType", { id: "relates-to" }],
  ["listTickets", {}],
  ["createTicket", { title: "x" }],
  ["nextTicket", { column: "todo" }],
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
      const { KanbanClient } = await load("../../src/client/index.ts");
      if (!KanbanClient) throw new Error("KanbanClient is not built yet");
      await withCore(
        Effect.gen(function* () {
          yield* seedF3();
          const client = (yield* KanbanClient) as any;
          yield* expectError(client[op](input), "board_required", 3);
        }).pipe(Effect.provide(KanbanClient.local)),
      );
    },
  );

  test("TC-CON-012 ticketTemplate with no board returns a template", async () => {
    const { withCore, seedF3 } = await sup();
    const { KanbanClient } = await load("../../src/client/index.ts");
    if (!KanbanClient) throw new Error("KanbanClient is not built yet");
    await withCore(
      Effect.gen(function* () {
        yield* seedF3();
        const client = (yield* KanbanClient) as any;
        const text = yield* client.ticketTemplate({});
        expect(typeof text).toBe("string");
        expect((text as string).length).toBeGreaterThan(0);
      }).pipe(Effect.provide(KanbanClient.local)),
    );
  });
});
