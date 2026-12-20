// Adapter helpers (plan 1.2). They load the adapters dynamically and loosely,
// because the CLI, MCP, TUI and serve modules are not built yet. The assumed
// entry points are named in each helper; the owners of the adapters adjust
// them here if the real API differs.
import {
  chmodSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { loadCore, tmpKbHome } from "./core.ts";
import { tmpDirTracked } from "./tmp.ts";

// biome-ignore lint/suspicious/noExplicitAny: adapters are loaded loosely until they exist
type Any = any;

export interface CliResult {
  stdout: string;
  stderr: string;
  exit: number;
}

/**
 * Calls the CLI entry point in-process against a `tmpKbHome()`. Assumes
 * `src/adapters/cli/index.ts` exports `run(argv, io): Promise<number>` where
 * `io = {stdout(s), stderr(s), tty, stdin, env}`. `tty: true` selects readable text,
 * `false` selects JSON. Pass `home` to reuse a store across calls.
 */
export const runCli = async (
  args: string[],
  opts: {
    env?: Record<string, string | undefined>;
    tty?: boolean;
    stdin?: string;
    home?: ReturnType<typeof tmpKbHome>;
  } = {},
): Promise<CliResult> => {
  const extra = Object.fromEntries(
    Object.entries(opts.env ?? {}).filter(([, v]) => v !== undefined),
  ) as Record<string, string>;
  const kb = opts.home ?? tmpKbHome(extra);
  const savedEnv = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(opts.env ?? {})) {
    savedEnv.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    const cli = (await import("../../src/adapters/cli/index.ts")) as Any;
    if (typeof cli.run !== "function")
      throw new Error("CLI entry point `run` is not built yet");
    let stdout = "";
    let stderr = "";
    const env: Record<string, string> = { ...process.env };
    for (const [k, v] of Object.entries(opts.env ?? {})) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    const exit = await cli.run(args, {
      stdout: (s: string) => {
        stdout += s;
      },
      stderr: (s: string) => {
        stderr += s;
      },
      tty: opts.tty ?? false,
      stdin: opts.stdin ?? "",
      env,
    });
    return { stdout, stderr, exit };
  } finally {
    for (const [k, v] of savedEnv) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (!opts.home) kb.restore();
  }
};

export interface McpHandle {
  listTools: () => Promise<
    { name: string; description?: string; inputSchema?: unknown }[]
  >;
  callTool: (
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    isError?: boolean;
    content: { type: string; text: string }[];
  }>;
  close: () => Promise<void>;
}

/**
 * Starts the MCP server in-process on a linked transport pair (McpTest, RFC-0006 §6).
 * Assumes `src/adapters/mcp/index.ts` exports `startTest({env}): Promise<McpHandle>`.
 */
export const withMcp = async (
  opts: { env?: Record<string, string> } = {},
): Promise<McpHandle & { kb: ReturnType<typeof tmpKbHome> }> => {
  const kb = tmpKbHome(opts.env);
  const mcp = (await import("../../src/adapters/mcp/index.ts")) as Any;
  if (typeof mcp.startTest !== "function") {
    kb.restore();
    throw new Error("MCP `startTest` is not built yet");
  }
  const h: McpHandle = await mcp.startTest({
    env: { ...process.env, ...opts.env },
  });
  return {
    ...h,
    kb,
    close: async () => {
      await h.close();
      kb.restore();
    },
  };
};

/**
 * The TUI view model and action queue over a real `KanbanClient.local`, with no terminal.
 * Assumes `src/adapters/tui/index.ts` exports `makeHarness(): Promise<{press(key), state(), status(), calls}>`.
 */
export const withTui = async (): Promise<Any> => {
  const tui = (await import("../../src/adapters/tui/index.ts")) as Any;
  if (typeof tui.makeHarness !== "function")
    throw new Error("TUI `makeHarness` is not built yet");
  return tui.makeHarness();
};

/** A small shell script in a temp dir that edits (appends `script`'s text) or waits on the file; use as `EDITOR`. */
export const fakeEditor = (
  script: { append?: string; replace?: string; sleep?: number } = {},
): string => {
  const dir = tmpDirTracked("kb-editor-");
  const file = join(dir, "editor.sh");
  const lines = ["#!/bin/sh"];
  if (script.sleep) lines.push(`sleep ${script.sleep}`);
  if (script.replace !== undefined)
    lines.push(`printf '%s' '${script.replace.replace(/'/g, "'\\''")}' > "$1"`);
  if (script.append !== undefined)
    lines.push(`printf '%s' '${script.append.replace(/'/g, "'\\''")}' >> "$1"`);
  writeFileSync(file, `${lines.join("\n")}\n`);
  chmodSync(file, 0o755);
  return file;
};

/**
 * Starts `kb serve` in-process on port 0 over a temp store. Assumes
 * `src/adapters/serve/index.ts` exports `start({port, headers}): Promise<{url, close}>`.
 */
export const withServe = async (
  opts: { headers?: Record<string, string> } = {},
): Promise<{ url: string; close: () => Promise<void> }> => {
  const kb = tmpKbHome();
  const servePath = "../../src/adapters/serve/index.ts";
  const serve = (await import(servePath).catch(() => ({}))) as Any;
  if (typeof serve.start !== "function") {
    kb.restore();
    throw new Error("`kb serve` is not built yet");
  }
  const s = await serve.start({ port: 0, headers: opts.headers });
  return {
    url: s.url,
    close: async () => {
      await s.close();
      kb.restore();
    },
  };
};

/**
 * The RFC-0004 §9 contract tests as a function of a `KanbanClient`, so the same suite runs
 * against `local` now and `remote` in M8. `make` builds a client over a fresh store.
 * Each case is a plain async function; the caller registers them with `test`.
 */
export const contractSuite = (
  make: () => Promise<{ client: Any; close: () => Promise<void> }>,
): { name: string; run: () => Promise<void> }[] => [
  {
    name: "reports its contract version",
    run: async () => {
      const { client, close } = await make();
      try {
        const v = await Effect.runPromise(
          client.version() as Effect.Effect<Any>,
        );
        if (typeof v.contractVersion !== "number")
          throw new Error("contractVersion missing");
      } finally {
        await close();
      }
    },
  },
  {
    name: "lists no boards on a new store",
    run: async () => {
      const { client, close } = await make();
      try {
        const boards = await Effect.runPromise(
          client.listBoards() as Effect.Effect<Any>,
        );
        if (boards.length !== 0) throw new Error("expected no boards");
      } finally {
        await close();
      }
    },
  },
];

const importRe =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;

const tsFiles = (dir: string): string[] => {
  const names = readdirSync(dir);
  return names.flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return tsFiles(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
};

/**
 * Reads the TypeScript files under `dir` and returns the import specifiers that match any of
 * `patterns`, as `<file> imports <specifier>` strings. Empty means clean.
 */
export const forbiddenImports = (
  dir: string,
  patterns: (RegExp | string)[],
): string[] =>
  tsFiles(dir).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(importRe)].flatMap((m) => {
      const spec = m[1] ?? m[2] ?? m[3] ?? m[4] ?? "";
      const hit = patterns.some((p) =>
        typeof p === "string" ? spec === p || spec.startsWith(p) : p.test(spec),
      );
      return hit ? [`${file} imports ${spec}`] : [];
    }),
  );

/** Every property name in a Schema's AST (walks TypeLiteral, Union, Arrays, Suspend, Declaration). */
export const schemaFieldNames = (schema: Any): string[] => {
  const names = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (node: Any): void => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    for (const key of ["propertySignatures", "fields"]) {
      const ps = node[key];
      if (Array.isArray(ps))
        for (const p of ps) {
          if (p?.name !== undefined) names.add(String(p.name));
          walk(p?.type);
        }
      else if (ps && typeof ps === "object")
        for (const [k, v] of Object.entries(ps)) {
          names.add(k);
          walk(v);
        }
    }
    for (const key of [
      "types",
      "elements",
      "rest",
      "members",
      "ast",
      "from",
      "to",
      "type",
    ]) {
      const v = node[key];
      if (Array.isArray(v)) v.forEach(walk);
      else walk(v);
    }
    if (typeof node.thunk === "function") walk(node.thunk());
  };
  walk(schema?.ast ?? schema);
  return [...names];
};

export { loadCore };
