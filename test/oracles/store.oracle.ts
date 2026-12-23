/**
 * This oracle owns one promise about the store: there is one, and everybody
 * finds it in the same place. It owns `storeHome` in `src/core/store.ts` and
 * `src/client/store-env.ts`.
 *
 * ```sh
 * KB_HOME=/k kb board create A                     # → /k/kb.sqlite
 * XDG_DATA_HOME=/x kb board create A               # → /x/kb/kb.sqlite
 * XDG_DATA_HOME= HOME=/home/me kb board create A   # → /home/me/.local/share/kb/kb.sqlite
 * ```
 *
 * All agents share the boards of one store. When the place depends on the
 * folder a command runs in, two agents work on different boards and neither
 * gets an error.
 *
 * Store location: for every environment, the store is in `KB_HOME`, else in `kb`
 * under `XDG_DATA_HOME`, else in `~/.local/share/kb`, and an empty variable
 * counts as not set. Authority: Decision by Hermanet Lay (GitHub hermanetlay),
 * 2026-12-23; PRD FR1; RFC-0002 §1.
 *
 * The model is that sentence. The driver runs a real command from a folder of
 * its own, through the CLI or an MCP tool, and then looks for store files in
 * every folder the command could have used. The command's environment must not
 * stay behind for the next one in the same process.
 *
 * Limits: folders are absolute paths. What is in the store is not checked here.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { vi } from "vitest";
import { run } from "../../src/adapters/cli/index.ts";
import { seen, type Trace } from "./world.ts";

type Setting = "not set" | "empty" | "a folder" | "a folder with a space";
const SETTINGS = [
  "not set",
  "empty",
  "a folder",
  "a folder with a space",
] as const satisfies readonly Setting[];

interface History {
  readonly kbHome: Setting;
  readonly xdg: Setting;
  /** `HOME` is empty, so the home folder is the one the system knows. */
  readonly noHome: boolean;
}

// The user's own home folder is never used.
const user = vi.hoisted(() => ({ home: "" }));
vi.mock("node:os", async (original) => ({
  ...(await original<typeof import("node:os")>()),
  homedir: () => user.home,
}));

const isFolder = (setting: Setting) => setting.startsWith("a folder");

const folder = (name: string, setting: Setting) =>
  setting === "a folder" ? name : `my ${name}`;

/** The store file, from the folder that holds everything. */
const model = ({ kbHome, xdg, noHome }: History): string => {
  if (isFolder(kbHome)) return `${folder("k", kbHome)}/kb.sqlite`;
  if (isFolder(xdg)) return `${folder("x", xdg)}/kb/kb.sqlite`;
  return `${noHome ? "user" : "home"}/.local/share/kb/kb.sqlite`;
};

const driver = async (
  { kbHome, xdg, noHome }: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const root = mkdtempSync(join(tmpdir(), "kb-store-oracle-"));
  const cwd = process.cwd();
  try {
    for (const name of ["home", "work"]) mkdirSync(join(root, name));
    process.chdir(join(root, "work"));
    const value = (name: string, setting: Setting) =>
      setting === "not set"
        ? undefined
        : isFolder(setting)
          ? join(root, folder(name, setting))
          : "";
    user.home = join(root, "user");
    const own: Record<string, string | undefined> = {
      ...process.env,
      XDG_DATA_HOME: "/nonexistent/kb-oracle",
    };
    delete own.KB_HOME;
    delete process.env.KB_HOME;
    process.env.XDG_DATA_HOME = own.XDG_DATA_HOME;
    let stderr = "";
    const exit = await run(["board", "create", "A"], {
      stdout: () => {},
      stderr: (text) => {
        stderr += text;
      },
      tty: false,
      stdin: { read: () => null },
      env: {
        HOME: noHome ? "" : join(root, "home"),
        KB_HOME: value("k", kbHome),
        XDG_DATA_HOME: value("x", xdg),
        XDG_CONFIG_HOME: join(root, "config"),
      },
    });
    observe("exit", exit === 0 ? 0 : { exit, stderr });
    // A server handles many requests in one process, so each leaves no trace.
    observe(
      "left behind",
      [...new Set([...Object.keys(own), ...Object.keys(process.env)])].filter(
        (key) => own[key] !== process.env[key],
      ),
    );
    observe(
      "stores",
      readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) =>
        f.endsWith("kb.sqlite"),
      ),
    );
  } finally {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  }
};

const LAW = "store location";

oracleProperty({
  id: "store-location",
  owns: ["src/core/store.ts#storeHome", "src/client/store-env.ts"],
  law: {
    statement:
      "For every environment, the store is in `KB_HOME`, else in `kb` under `XDG_DATA_HOME`, else in `~/.local/share/kb`, and an empty variable counts as not set.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR1; RFC-0002 §1.",
    limits: "Folders are absolute paths.",
  },
  histories: {
    arbitrary: fc.record<History>({
      kbHome: fc.constantFrom<Setting[]>(...SETTINGS),
      xdg: fc.constantFrom<Setting[]>(...SETTINGS),
      noHome: fc.boolean(),
    }),
    runs: 10,
    fixedSeeds: [3],
    states: [
      ...SETTINGS.flatMap((a) => SETTINGS.map((b) => `${a}, ${b}`)),
      "HOME empty",
    ],
    constructed: [
      ...SETTINGS.flatMap((kbHome) =>
        SETTINGS.map((xdg) => ({
          name: `KB_HOME ${kbHome}, XDG_DATA_HOME ${xdg}`,
          enters: [`${kbHome}, ${xdg}`],
          build: (): History => ({ kbHome, xdg, noHome: false }),
        })),
      ),
      ...(["not set", "empty"] as const).map((xdg) => ({
        name: `HOME empty, XDG_DATA_HOME ${xdg}`,
        enters: ["HOME empty"],
        build: (): History => ({ kbHome: "not set", xdg, noHome: true }),
      })),
    ],
    bases: 1,
    fixed: [
      {
        name: "nothing is set",
        history: { kbHome: "not set", xdg: "not set", noHome: false },
      },
    ],
  },
  model,
  reached: ({ kbHome, xdg, noHome }) => [
    `${kbHome}, ${xdg}`,
    ...(noHome ? ["HOME empty"] : []),
  ],
  driver,
  check: (_history, trace, file) =>
    differs("exit", LAW, seen(trace, "exit"), 0) ??
    differs("stores", LAW, seen(trace, "stores"), [file]) ??
    differs("left behind", LAW, seen(trace, "left behind"), []) ??
    pass,
  calibrations: [
    {
      name: "the store is in the working folder",
      law: LAW,
      history: { fixed: "nothing is set" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "stores"
            ? { ...o, value: ["work/kb/kb.sqlite"] }
            : o,
        ),
    },
  ],
});
