import { describe, expect, test } from "bun:test";
import { Effect, Option } from "effect";
import { Markdown } from "../../src/core/index.ts";
import { schemaFieldNames } from "../support/index.ts";

// Pure unit tests for the markdown format (RFC-0002 section 5, RFC-0003 section 6).
// Markdown has no layer and no state, so these tests use plain values.

const view = {
  id: "LPF1-3",
  rev: 4,
  title: "Fix login redirect",
  column: "in-progress",
  tags: ["auth", "bug"],
  links: [{ type: "depends-on", to: "LPF1-1" }],
  archived: false,
  created: "2026-12-16T09:12:00Z",
  updated: "2026-12-16T10:40:00Z",
  body: "Users land on /home instead of the page they asked for.",
  claim: { holder: "agent-a", claimed_at: "2026-12-16T10:00:00Z" },
};

const either = <A, E>(e: Effect.Effect<A, E>) =>
  Effect.runSync(Effect.result(e));

describe("TC-MD-021 unparseable input fails with invalid_input and the line", () => {
  const cases: ReadonlyArray<readonly [string, string, number]> = [
    ["no closing ---", "---\ntitle: x\nBody", 3],
    ["bad yaml on line 3", "---\ntitle: x\ntags: [a, \n---\nBody", 3],
    ["tags value is not a list", "---\ntitle: x\ntags: auth\n---\nBody", 3],
    [
      "links entry without to",
      "---\ntitle: x\nlinks:\n  - { type: depends-on }\n---\nBody",
      4,
    ],
    ["frontmatter is a list", "---\n- a\n- b\n---\nBody", 2],
    ["tab indentation", "---\ntitle: x\n\tcolumn: todo\n---\nBody", 3],
    ["unclosed quote", '---\ntitle: "x\n---\nBody', 2],
  ];
  for (const [name, text, line] of cases) {
    test(`TC-MD-021 ${name}`, () => {
      const r = either(Markdown.parse(text));
      expect(r._tag).toBe("Failure");
      if (r._tag !== "Failure") return;
      const err = r.failure as { _tag: string; code: string; message: string };
      expect(err.code).toBe("invalid_input");
      expect(err.message).toContain(`line ${line}`);
    });
  }
});

describe("TC-MD-024 CRLF line endings and trailing newlines", () => {
  test("TC-MD-024 CRLF input parses to LF", () => {
    const r = Effect.runSync(
      Markdown.parse("---\r\ntitle: x\r\n---\r\nline one\r\nline two\r\n"),
    );
    expect(r.body).toBe("line one\nline two");
    expect(r.body).not.toContain("\r");
  });

  test("TC-MD-024 a body with no final newline is stored as it is", () => {
    const r = Effect.runSync(Markdown.parse("---\ntitle: x\n---\nno newline"));
    expect(r.body).toBe("no newline");
  });

  test("TC-MD-024 write(parse(write(v))) equals write(v)", () => {
    const once = Markdown.write(view);
    const twice = Markdown.write(Effect.runSync(Markdown.parse(once)) as never);
    expect(twice).toBe(once);
    expect(once.endsWith("\n")).toBe(true);
    expect(once.endsWith("\n\n")).toBe(false);
    expect(once).not.toContain("\r");
  });
});

describe("TC-MD-025 template without a board", () => {
  const text = Markdown.template({ board: Option.none() });
  test("TC-MD-025 shape", () => {
    expect(text.startsWith("---\ntitle:\n")).toBe(true);
    expect(text).toContain("<column id>");
    expect(text).toContain("<BOARD ID>-1");
    for (const t of ["depends-on", "blocks", "relates-to"])
      expect(text).toContain(t);
    expect(text.trimEnd().endsWith("Describe the work here.")).toBe(true);
    for (const key of ["id", "rev", "created", "updated"])
      expect(text).not.toMatch(new RegExp(`^${key}:`, "m"));
  });
  test("TC-MD-025 snapshot", () => {
    expect(text).toMatchSnapshot();
  });
});

describe("TC-MD-031 markdown carries text only", () => {
  const ops = [
    "exportTicket",
    "ticketTemplate",
    "createFromMarkdown",
    "updateFromMarkdown",
  ] as const;
  const operations = async () => {
    const client = (await import("../../src/client/index.ts")) as {
      operations?: Record<string, { input?: unknown; output?: unknown }>;
    };
    return client.operations;
  };
  for (const op of ops) {
    test(`TC-MD-031 ${op} has no path field`, async () => {
      const operation = (await operations())?.[op];
      expect(operation).toBeDefined();
      expect(operation?.input).toBeDefined();
      expect(operation?.output).toBeDefined();
      const names = [
        ...schemaFieldNames(operation?.input as never),
        ...schemaFieldNames(operation?.output as never),
      ];
      for (const bad of ["path", "file", "filename", "dir"])
        expect(names).not.toContain(bad);
    });
  }
});

describe("TC-MD-001 export writes every key and no claim (unit part)", () => {
  test("TC-MD-001 keys in order, body after closing ---", () => {
    const text = Markdown.write(view);
    const keys = [
      "id",
      "rev",
      "title",
      "column",
      "tags",
      "links",
      "archived",
      "created",
      "updated",
    ];
    const head = text.split("\n---\n")[0] ?? "";
    const found = head
      .split("\n")
      .map((l) => /^([a-z]+):/.exec(l)?.[1])
      .filter((k): k is string => !!k);
    expect(found).toEqual(keys);
    expect(text.endsWith(`---\n${view.body}\n`)).toBe(true);
    expect(text).not.toContain("claim");
    expect(text).not.toContain("holder");
  });
});

describe("TC-MD-006 create without frontmatter (unit part)", () => {
  test("TC-MD-006 first # line is the title", () => {
    const r = Effect.runSync(Markdown.parseCreate("# Fix login\nBody text"));
    expect(r.title).toBe("Fix login");
    expect(r.body).toBe("Body text");
  });
});

describe("TC-MD-007 create without a title (unit part)", () => {
  const inputs = [
    ["no title key", "---\ncolumn: todo\n---\nBody"],
    ["no # line", "Just some text"],
    ["template text", Markdown.template({ board: Option.none() })],
  ] as const;
  for (const [name, text] of inputs) {
    test(`TC-MD-007 ${name}`, () => {
      const r = either(Markdown.parseCreate(text));
      expect(r._tag).toBe("Failure");
      if (r._tag !== "Failure") return;
      const err = r.failure as { code: string; message: string };
      expect(err.code).toBe("invalid_input");
      expect(err.message.toLowerCase()).toContain("title");
    });
  }
});

describe("TC-MD-022 --- and odd text inside the description (unit part)", () => {
  test("TC-MD-022 body survives exactly", () => {
    const body = "a\n---\ntitle: x\nb";
    const text = Markdown.write({ ...view, body });
    const parsed = Effect.runSync(Markdown.parse(text));
    expect(parsed.body).toBe(body);
    expect(parsed.title).toBe(view.title);
  });
});

// Tags only hold a-z, 0-9, `-` and `_` (OQ-44), so only the title can need quoting.
describe("TC-MD-023 titles needing YAML quoting (unit part)", () => {
  test("TC-MD-023 title and tags are identical after write then parse", () => {
    const title = 'Fix: login # redirect "now"';
    const tags = ["a-b", "c_d"];
    const text = Markdown.write({ ...view, title, tags });
    const parsed = Effect.runSync(Markdown.parse(text));
    expect(parsed.title).toBe(title);
    expect(parsed.tags).toEqual(tags);
  });
  test("TC-MD-023 a plain title is not quoted", () => {
    expect(Markdown.write(view)).toContain("title: Fix login redirect\n");
  });
});
