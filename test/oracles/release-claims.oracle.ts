/**
 * This oracle owns two promises about taking every claim off a board: it happens
 * only when you name the board, and the answer tells you whose work you stopped.
 * It owns `release-claims` in `src/adapters/cli/commands/board.ts`, the tool
 * `release_board_claims` in `src/adapters/mcp/tools/boards.ts`, and
 * `releaseBoard` in `src/core/claims.ts`.
 *
 * ```sh
 * kb board release-claims --board A1 --as me
 * # [{"ticket_id":"A1-1","holder":"ann","claimed_at":"2026-12-23T13:01:58Z"}]
 * KB_BOARD=A1 kb board release-claims --as me
 * # refused with `board_required`, and ann still holds A1-1
 * ```
 *
 * The command is for after a crash. It stops everybody on the board, so a setting
 * that was made for listing tickets must not be enough to run it. The person who
 * runs it then has to tell the holders, and needs to know who they are and how
 * long they had been at work.
 *
 * Release answer: for every board-wide release, the answer lists each released
 * ticket once, with who held it and when they claimed it, and gives no other
 * time. Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23;
 * PRD FR23; RFC-0005 §4.
 *
 * Release needs a board: for every board-wide release that does not name the
 * board in the request itself, nothing is released, even when `KB_BOARD` is set.
 * Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR23;
 * RFC-0006 §3.
 *
 * A history is a store with one or two boards, who claimed which ticket and when,
 * and one request by the command or by the tool. The driver writes the claim
 * times into a real store, makes the request, and reads which claims are left.
 * The model keeps the list of claims, and takes away those of the named board.
 *
 * Limits: the order of the released tickets is free. The time of the release is
 * in the history of each ticket, which `claims.oracle.ts` owns. Text for people
 * must have each ticket and its holder; its other words are free.
 */
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Layer, Logger } from "effect";
import fc from "fast-check";
import { run } from "../../src/adapters/cli/index.ts";
import { startTest } from "../../src/adapters/mcp/index.ts";
import { Boards } from "../../src/core/boards.ts";
import { Claims } from "../../src/core/claims.ts";
import { CoreLiveWith } from "../../src/core/layers.ts";
import { Tickets } from "../../src/core/tickets.ts";
import { type Run, seen, type Trace } from "./world.ts";

const NAMES = ["Alpha", "Beta"] as const;
const IDS = ["A1", "B1"] as const;
const HOLDERS = [null, "ann", "bob"] as const;
const TIMES = [
  "2001-01-01T00:00:00Z",
  "2026-12-23T13:01:58Z",
  "2026-12-22T09:30:00Z",
] as const;

/** How the board is named: in the request, only in `KB_BOARD`, or not at all. */
const NAMED = [
  "in the request",
  "in the request, with another KB_BOARD",
  "only in KB_BOARD",
  "nowhere",
] as const;
const WAYS = [
  "the command",
  "the command, for people",
  "the command, for people, with --json",
  "the tool",
] as const;

interface Ticket {
  readonly board: 0 | 1;
  readonly holder: (typeof HOLDERS)[number];
  readonly at: (typeof TIMES)[number];
}

interface History {
  readonly boards: 1 | 2;
  readonly tickets: readonly Ticket[];
  readonly named: (typeof NAMED)[number];
  readonly way: (typeof WAYS)[number];
}

interface Claim {
  readonly ticket_id: string;
  readonly holder: string;
  readonly claimed_at: string;
}

/** The claims of a store, and the board each one is on. */
const claimsOf = (h: History): (Claim & { board: number })[] => {
  const made = [0, 0];
  return h.tickets.flatMap(({ board: wanted, holder, at }) => {
    const board = Math.min(wanted, h.boards - 1);
    made[board] = (made[board] as number) + 1;
    const ticket_id = `${IDS[board]}-${made[board]}`;
    return holder === null
      ? []
      : [{ ticket_id, holder, claimed_at: at, board }];
  });
};

const isNamed = ({ named }: History) => named.startsWith("in the request");

const byTicket = <T extends { ticket_id: string }>(claims: readonly T[]): T[] =>
  claims.toSorted((a, b) => (a.ticket_id < b.ticket_id ? -1 : 1));

const model = (h: History) => {
  const claims = byTicket(claimsOf(h)).map(({ board, ...claim }) => ({
    claim,
    released: isNamed(h) && board === 0,
  }));
  return {
    answer: isNamed(h)
      ? claims.filter((c) => c.released).map((c) => c.claim)
      : "board_required",
    left: claims.filter((c) => !c.released).map((c) => c.claim.ticket_id),
  };
};

const driver = async (
  h: History,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> => {
  const home = mkdtempSync(join(tmpdir(), "kb-release-oracle-"));
  const claims = claimsOf(h);
  try {
    process.env.KB_HOME = home;
    const fill: Run<void> = Effect.gen(function* () {
      for (const name of NAMES.slice(0, h.boards))
        yield* (yield* Boards).create({ name });
      for (const { board } of h.tickets)
        yield* (yield* Tickets).create({
          board: IDS[Math.min(board, h.boards - 1)] as string,
          title: "x",
        });
      for (const { ticket_id, holder } of claims)
        yield* (yield* Claims).claim({ id: ticket_id, holder });
    });
    await Effect.runPromise(
      Effect.scoped(
        Effect.provide(fill, Layer.mergeAll(CoreLiveWith(), Logger.layer([]))),
      ) as Effect.Effect<void>,
    );
    const store = new Database(join(home, "kb.sqlite"));
    for (const { ticket_id, claimed_at } of claims)
      store.run("update claims set claimed_at = ? where ticket_id = ?", [
        claimed_at,
        ticket_id,
      ]);

    const env = {
      HOME: home,
      KB_HOME: home,
      ...(h.named === "only in KB_BOARD" ? { KB_BOARD: IDS[0] } : {}),
      ...(h.named === "in the request, with another KB_BOARD"
        ? { KB_BOARD: "ZZ9" }
        : {}),
    };
    if (h.way === "the tool") {
      const server = await startTest({ env, stderr: () => {} });
      const result = await server.callTool("release_board_claims", {
        holder: "me",
        ...(isNamed(h) ? { board: IDS[0] } : {}),
      });
      await server.close();
      const { released, code } = (result.structuredContent ?? {}) as {
        released?: Claim[];
        code?: string;
      };
      observe("answer", released ? byTicket(released) : code);
    } else {
      const people = h.way === "the command, for people";
      let stdout = "";
      let stderr = "";
      const exit = await run(
        [
          ...["board", "release-claims", "--as", "me"],
          ...(isNamed(h) ? ["--board", IDS[0]] : []),
          ...(h.way.endsWith("--json") ? ["--json"] : []),
        ],
        {
          stdout: (text) => {
            stdout += text;
          },
          stderr: (text) => {
            stderr += text;
          },
          tty: h.way.startsWith("the command, for people"),
          stdin: { read: () => null },
          env,
        },
      );
      // An error for people has a sentence and no code, but its own exit code.
      const refused = people
        ? exit === 3
        : stderr.includes('"code":"board_required"');
      observe(
        "answer",
        exit !== 0
          ? refused
            ? "board_required"
            : stderr
          : people
            ? // The sentence has no time, so the claim time comes from the history.
              byTicket(
                claims.flatMap(({ board: _board, ...claim }) =>
                  stdout
                    .split("\n")
                    .filter(
                      (line) =>
                        line.includes(`${claim.ticket_id} `) &&
                        line.includes(claim.holder),
                    )
                    .map(() => claim),
                ),
              )
            : byTicket(JSON.parse(stdout) as Claim[]),
      );
    }
    observe(
      "left",
      store
        .query<{ ticket_id: string }, []>(
          "select ticket_id from claims order by ticket_id",
        )
        .all()
        .map((row) => row.ticket_id),
    );
    store.close();
  } catch (error) {
    observe("crash", String(error));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
};

const ANSWER_LAW = "release answer";
const NAMED_LAW = "release needs a board";

const held = (holder: Ticket["holder"], choice: Partial<Ticket> = {}) =>
  ({ board: 0, holder, at: TIMES[0], ...choice }) as Ticket;

const BUSY: History = {
  boards: 2,
  tickets: [
    held("ann"),
    held(null),
    held("bob", { at: TIMES[1] }),
    held("ann", { board: 1 }),
  ],
  named: "in the request",
  way: "the command",
};

const reached = (h: History): string[] => [
  h.way,
  h.named,
  `${h.boards} boards`,
  ...(claimsOf(h).length === 0 ? ["nobody holds a ticket"] : []),
  ...(claimsOf(h).some((c) => c.board === 1) ? ["a claim elsewhere"] : []),
];

const histories = {
  arbitrary: fc.record<History>({
    boards: fc.constantFrom<History["boards"][]>(1, 2),
    tickets: fc.array(
      fc.record<Ticket>({
        board: fc.constantFrom<Ticket["board"][]>(0, 1),
        holder: fc.constantFrom(...HOLDERS),
        at: fc.constantFrom(...TIMES),
      }),
      { maxLength: 5 },
    ),
    named: fc.constantFrom(...NAMED),
    way: fc.constantFrom(...WAYS),
  }),
  runs: 25,
  states: [
    ...WAYS,
    ...NAMED,
    "1 boards",
    "2 boards",
    "nobody holds a ticket",
    "a claim elsewhere",
  ],
  constructed: [
    ...WAYS.flatMap((way) =>
      NAMED.flatMap((named) =>
        ([1, 2] as const).map((boards) => ({
          name: `${way}, named ${named}, ${boards} boards`,
          enters: [way, named, `${boards} boards`],
          build: (): History => ({ ...BUSY, way, named, boards }),
        })),
      ),
    ),
    {
      name: "a claim on another board",
      enters: ["a claim elsewhere"],
      build: (): History => BUSY,
    },
    {
      name: "a board without claims",
      enters: ["nobody holds a ticket"],
      build: (): History => ({ ...BUSY, tickets: [held(null)] }),
    },
  ],
  bases: 1,
  fixed: [
    { name: "two claims", history: BUSY },
    {
      name: "only KB_BOARD",
      history: { ...BUSY, named: "only in KB_BOARD" as const },
    },
  ],
};

const change = (checkpoint: string, value: unknown) => (trace: Trace) =>
  trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));

const OWNS = [
  "src/adapters/cli/commands/board.ts",
  "src/adapters/mcp/tools/boards.ts",
  "src/core/claims.ts#releaseBoard",
];

oracleProperty({
  id: "release-claims-answer",
  owns: OWNS,
  law: {
    statement:
      "For every board-wide release, the answer lists each released ticket once, with who held it and when they claimed it, and gives no other time.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR23; RFC-0005 §4.",
    limits:
      "The order of the tickets is free. Text for people is only checked for the tickets and their holders.",
  },
  histories: { ...histories, fixedSeeds: [61] },
  model,
  reached,
  driver,
  check: (h, trace, owed) =>
    differs("crash", ANSWER_LAW, seen(trace, "crash"), undefined) ??
    (isNamed(h)
      ? differs("answer", ANSWER_LAW, seen(trace, "answer"), owed.answer)
      : undefined) ??
    pass,
  calibrations: [
    {
      name: "the time of the release is added",
      law: ANSWER_LAW,
      history: { fixed: "two claims" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer"
            ? {
                ...o,
                value: (o.value as Claim[]).map((c) => ({
                  ...c,
                  released_at: TIMES[1],
                })),
              }
            : o,
        ),
    },
    {
      name: "a released ticket is left out",
      law: ANSWER_LAW,
      history: { fixed: "two claims" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer"
            ? { ...o, value: (o.value as Claim[]).slice(1) }
            : o,
        ),
    },
  ],
});

oracleProperty({
  id: "release-claims-named-board",
  owns: OWNS,
  law: {
    statement:
      "For every board-wide release that does not name the board in the request itself, nothing is released, even when `KB_BOARD` is set.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR23; RFC-0006 §3.",
    limits:
      "The refusal is board_required, also with one board. Its message is owned by boards.oracle.ts.",
  },
  histories: { ...histories, fixedSeeds: [67] },
  model,
  reached,
  driver,
  check: (h, trace, owed) =>
    differs("crash", NAMED_LAW, seen(trace, "crash"), undefined) ??
    differs("left", NAMED_LAW, seen(trace, "left"), owed.left) ??
    (isNamed(h)
      ? undefined
      : differs("answer", NAMED_LAW, seen(trace, "answer"), owed.answer)) ??
    pass,
  calibrations: [
    {
      name: "KB_BOARD was enough",
      law: NAMED_LAW,
      history: { fixed: "only KB_BOARD" },
      corrupt: change("left", ["B1-1"]),
    },
  ],
});
