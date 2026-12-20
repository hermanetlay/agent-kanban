import { describe, expect, test } from "bun:test";
import { Schema } from "effect";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

// errors.md section 1 plus the accepted section 2 codes.
const TABLE: Record<string, number> = {
  unexpected: 1,
  invalid_input: 2,
  board_required: 3,
  board_exists: 4,
  confirmation_required: 5,
  column_exists: 6,
  tag_exists: 7,
  file_exists: 8,
  not_available: 9,
  board_not_found: 10,
  ticket_not_found: 11,
  column_not_found: 12,
  reltype_not_found: 13,
  tag_not_found: 14,
  link_not_found: 15,
  already_claimed: 20,
  not_claim_holder: 21,
  cycle_detected: 22,
  tag_in_use: 23,
  ticket_changed: 24,
  column_not_empty: 25,
  reltype_in_use: 26,
  not_claimed: 27,
  schema_outdated: 30,
  schema_too_new: 31,
  db_busy: 32,
  db_corrupt: 33,
  sqlite_unsupported: 34,
  remote_unreachable: 40,
  remote_incompatible: 41,
  remote_unsupported: 42,
  holder_mismatch: 43,
  backup_failed: 50,
  restore_failed: 51,
};

/** A valid sample value for a field Schema, to build an error instance and read its code. */
const sampleFor = (schema: any): unknown => {
  const ast = schema?.ast ?? schema;
  switch (ast?._tag) {
    case "Number":
      return 1;
    case "String":
      return "x";
    case "Boolean":
      return false;
    case "Literal":
      return ast.literal;
    case "Null":
      return null;
    case "Undefined":
      return undefined;
    case "Arrays":
      return [];
    case "Objects":
      return Object.fromEntries(
        (ast.propertySignatures ?? []).map((p: any) => [
          p.name,
          sampleFor(p.type),
        ]),
      );
    case "Union": {
      const types: any[] = ast.types ?? ast.options ?? [];
      if (types.some((t) => t._tag === "Undefined")) return undefined;
      for (const t of types) {
        if (t._tag === "Undefined") continue;
        return sampleFor(t);
      }
      return undefined;
    }
    default:
      return undefined;
  }
};

/** Builds an instance of a `Schema.TaggedError` class and reads its `code` field. */
const codeOf = (C: any): string => {
  const props: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(C.fields ?? {})) {
    if (name === "_tag") continue;
    props[name] = sampleFor(field);
  }
  const instance = new C(props);
  if (typeof instance.code === "string") return instance.code;
  throw new Error(
    `error class ${C.name ?? "(anonymous)"} has no string code on its instance`,
  );
};

const exitOf = (entry: unknown): number =>
  typeof entry === "number" ? entry : (entry as { exit: number }).exit;

describe("error table", () => {
  test("TC-CON-008 The error table is complete and consistent", async () => {
    const errors = await load("../../src/core/errors.ts");
    const clientErrors = await load("../../src/client/errors.ts").catch(
      () => undefined,
    );
    const errorTable: Record<string, unknown> | undefined =
      errors.errorTable ?? clientErrors?.errorTable;
    expect(errorTable).toBeDefined();
    const codeToExit = new Map(
      Object.entries(errorTable ?? {}).map(([code, entry]) => [
        code,
        exitOf(entry),
      ]),
    );
    const exitToCode = new Map<number, string>();
    for (const [code, exit] of codeToExit) {
      expect(exitToCode.has(exit)).toBe(false); // no exit appears twice
      exitToCode.set(exit, code);
    }
    expect(Object.fromEntries(codeToExit)).toEqual(TABLE);
    expect(codeToExit.size).toBe(exitToCode.size); // one-to-one
    expect(exitToCode.has(0)).toBe(false);
    expect(exitToCode.has(60)).toBe(false);

    // each error class has one code and one exit; `unexpected` is a defect, not a class
    const isErrorClass = (v: any): boolean => {
      if (typeof v !== "function" || !(v.prototype instanceof Error))
        return false;
      if (!Schema.isSchema(v)) return false;
      const fields = (v as any).fields;
      return typeof fields === "object" && fields !== null && "_tag" in fields;
    };
    const classes = [
      ...new Set(
        [...Object.values(errors), ...Object.values(clientErrors ?? {})].filter(
          isErrorClass,
        ),
      ),
    ] as any[];
    const expectedCodes = new Set(
      [...codeToExit.keys()].filter((code) => code !== "unexpected"),
    );
    expect(classes.length).toBe(expectedCodes.size);
    const seen = new Map<string, number>();
    for (const C of classes) {
      const code = codeOf(C);
      expect(errorTable?.[code]).toBeDefined();
      seen.set(code, (seen.get(code) ?? 0) + 1);
    }
    for (const [code, n] of seen) expect([code, n]).toEqual([code, 1]);
    expect([...seen.keys()].sort()).toEqual([...expectedCodes].sort());
  });
});
