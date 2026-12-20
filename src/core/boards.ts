import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub; named input/output shapes are pinned by the implementing phase
type Any = any;
type M = (input: Any) => Effect.Effect<Any, Any, Any>;

export interface BoardsShape {
  create: M;
  rename: M;
  delete: M;
  list: M;
  resolve: M;
  resolveForTemplate: M;
  setStaleThreshold: M;
  listColumns: M;
  addColumn: M;
  renameColumn: M;
  removeColumn: M;
  reorderColumn: M;
  setColumnFlags: M;
  listRelTypes: M;
  addRelType: M;
  removeRelType: M;
}

/** Boards, columns and relationship types (RFC-0003 §2). Phases 4-5 implement. */
export class Boards extends Context.Service<Boards, BoardsShape>()(
  "kb/Boards",
) {}

const stub = (name: string): M =>
  ((_input: Any) => todo(`Boards.${name}`)()) as M;

export const BoardsLive: Layer.Layer<Boards> = Layer.succeed(Boards, {
  create: stub("create"),
  rename: stub("rename"),
  delete: stub("delete"),
  list: stub("list"),
  resolve: stub("resolve"),
  resolveForTemplate: stub("resolveForTemplate"),
  setStaleThreshold: stub("setStaleThreshold"),
  listColumns: stub("listColumns"),
  addColumn: stub("addColumn"),
  renameColumn: stub("renameColumn"),
  removeColumn: stub("removeColumn"),
  reorderColumn: stub("reorderColumn"),
  setColumnFlags: stub("setColumnFlags"),
  listRelTypes: stub("listRelTypes"),
  addRelType: stub("addRelType"),
  removeRelType: stub("removeRelType"),
});
