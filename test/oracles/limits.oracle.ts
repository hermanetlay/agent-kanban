/**
 * This oracle owns one promise about the text people give `kb`: how long it may
 * be. It owns `requireTitle`, `validateBody`, `normaliseTags` and
 * `withinTagLimit` in `src/core/tickets.ts`, `src/core/tag-name.ts`,
 * `validateHolder` in `src/core/claims.ts` and `validateBoardName` in
 * `src/core/boards.ts`.
 *
 * ```ts
 * create({ title: "x".repeat(200) }) // → a ticket
 * create({ title: "x".repeat(201) }) // → refused with `invalid_input`
 * claim({ id, holder: "😀".repeat(200) }) // → held: an emoji is one character
 * claim({ id, holder: "  " }) // → refused with `invalid_input`: nobody can read who holds it
 * ```
 *
 * A limit that is one too low refuses work that the documents allow, and one
 * that is missing lets a single ticket fill every list. A person counts
 * characters, not the units a computer stores them in, so a limit that counts an
 * emoji twice looks like a wrong error message.
 *
 * Limits: for every title, description, tag, tag list, holder and board name, a
 * value at its limit is accepted, and a blank one (except a description) or one
 * over the limit is refused, and nothing changes. Authority: Decision by
 * Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR3a, FR7 and FR13.
 *
 * A history names what is given, by which call, and as how many of which
 * character. The model is the table of limits below, and compares the number in
 * the history with it. It never measures the text. The driver makes the text,
 * makes the call, and reads every row of the store before and after. An accepted
 * value must be there afterwards, exactly as it was given.
 *
 * Limits of this oracle: a character is one Unicode code point, so an emoji made
 * of several parts counts as several. A blank value is empty or only spaces; an
 * empty list of tags is not blank. A tag and a board name take only the
 * characters that the PRD names, so an emoji there is refused at any length.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect } from "effect";
import fc from "fast-check";
import { Boards } from "../../src/core/boards.ts";
import { Claims } from "../../src/core/claims.ts";
import { Tickets } from "../../src/core/tickets.ts";
import {
  emptyWorld,
  everything,
  outcome,
  type Run,
  seen,
  type Trace,
} from "./world.ts";

const CHARACTERS = { letter: "a", emoji: "😀", space: " " } as const;
/** How many bytes each one takes in UTF-8. */
const BYTES = { letter: 1, emoji: 4, space: 1 } as const;

const LIMITS = {
  title: 200,
  /** In bytes. */
  description: 64 * 1024,
  tag: 50,
  /** In tags. */
  "tag list": 20,
  holder: 200,
  "board name": 100,
} as const;

type Field = keyof typeof LIMITS;

/** The calls that take each value. */
const CALLS = {
  title: ["create", "update"],
  description: ["create", "update"],
  tag: ["create", "update"],
  "tag list": ["create", "update"],
  holder: ["claim", "release", "release board"],
  "board name": ["create", "rename"],
} as const satisfies Record<Field, readonly string[]>;

interface History {
  readonly field: Field;
  readonly call: number;
  readonly character: keyof typeof CHARACTERS;
  /** From the limit, or from nothing. */
  readonly from: "limit" | "nothing";
  readonly plus: number;
}

interface Plan {
  readonly field: Field;
  readonly call: string;
  readonly character: keyof typeof CHARACTERS;
  readonly count: number;
}

const resolve = ({ field, call, character, from, plus }: History): Plan => {
  const size = field === "description" ? BYTES[character] : 1;
  return {
    field,
    call: CALLS[field][call % CALLS[field].length] as string,
    character: field === "tag list" ? "letter" : character,
    count: from === "nothing" ? Math.abs(plus) : LIMITS[field] / size + plus,
  };
};

const accepted = ({ field, character, count }: Plan): boolean => {
  if (field === "description")
    return count * BYTES[character] <= LIMITS.description;
  if (field === "tag list") return count <= LIMITS[field];
  const plain = field === "tag" || field === "board name";
  if (character === "space" || (plain && character === "emoji")) return false;
  return count > 0 && count <= LIMITS[field];
};

const TITLE = "Before";

const driver = (
  { field, call, character, count }: Plan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  emptyWorld(
    Effect.gen(function* () {
      const boards = yield* Boards;
      const tickets = yield* Tickets;
      const claims = yield* Claims;
      const text = CHARACTERS[character].repeat(count);
      const board = (yield* boards.create({ name: "Oracle Board" })).board_id;
      const { id } = yield* tickets.create({ board, title: TITLE });
      if (call.startsWith("release"))
        yield* claims.claim({ id, holder: "ann" });

      const tags =
        field === "tag"
          ? [text]
          : Array.from({ length: count }, (_, i) => `t${i}`);
      const onTicket = (part: {
        title?: string;
        body?: string;
        tags?: string[];
      }): Run<unknown> => {
        const { tags: add, ...rest } = part;
        return call === "create"
          ? tickets.create({ board, title: TITLE, ...part })
          : tickets.update({
              id,
              ...rest,
              ...(add === undefined ? {} : { tags_add: add }),
            });
      };
      const calls: Record<Field, () => Run<unknown>> = {
        title: () => onTicket({ title: text }),
        description: () => onTicket({ body: text }),
        tag: () => onTicket({ tags }),
        "tag list": () => onTicket({ tags }),
        holder: () =>
          call === "claim"
            ? claims.claim({ id, holder: text })
            : call === "release"
              ? claims.release({ id, holder: text, force: true })
              : claims.releaseBoard({ board, holder: text }),
        "board name": () =>
          call === "create"
            ? boards.create({ name: text })
            : boards.rename({ board, name: text }),
      };

      const before = yield* everything;
      const answer = yield* outcome(calls[field]());
      observe("answer", answer);
      if (answer !== "ok") {
        observe("changed", (yield* everything) !== before);
        return;
      }
      const ticket = yield* tickets
        .get({
          id: field !== "holder" && call === "create" ? `${board}-2` : id,
        })
        .pipe(Effect.catch(() => tickets.get({ id })));
      const last = (yield* claims.history({ id }))[0];
      const kept: Record<Field, () => boolean> = {
        title: () => ticket.title === text,
        description: () => ticket.body === text,
        tag: () => ticket.tags.join() === tags.join(),
        "tag list": () => ticket.tags.join() === tags.toSorted().join(),
        holder: () => last?.performed_by === text,
        "board name": () => names.includes(text),
      };
      const names = (yield* boards.list()).map(({ name }) => name);
      observe("kept", kept[field]());
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

const LAW = "limits";
const FIELDS = Object.keys(LIMITS) as Field[];

const at = (field: Field, choice: Partial<History> = {}): History => ({
  field,
  call: 0,
  character: "letter",
  from: "limit",
  plus: 0,
  ...choice,
});

const reached = (plan: Plan): string[] => {
  const { field, character, count } = plan;
  const size = field === "description" ? BYTES[character] : 1;
  const over = count * size - LIMITS[field];
  return [
    `${field}: ${plan.call}`,
    ...(over === 0 && accepted(plan) ? [`${field}: at the limit`] : []),
    ...(over > 0 && over <= size ? [`${field}: one over`] : []),
    ...(field !== "tag list" && (count === 0 || character === "space")
      ? [`${field}: blank`]
      : []),
    ...(character === "emoji" && accepted(plan) && over === 0
      ? [`${field}: emoji at the limit`]
      : []),
  ];
};

oracleProperty({
  id: "limits",
  owns: [
    "src/core/tickets.ts#requireTitle",
    "src/core/tickets.ts#validateBody",
    "src/core/tickets.ts#normaliseTags",
    "src/core/tickets.ts#withinTagLimit",
    "src/core/tag-name.ts",
    "src/core/claims.ts#validateHolder",
    "src/core/boards.ts#validateBoardName",
  ],
  law: {
    statement:
      "For every title, description, tag, tag list, holder and board name, a value at its limit is accepted, and a blank one (except a description) or one over the limit is refused, and nothing changes.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR3a, FR7, FR13.",
    limits:
      "A character is one Unicode code point. An empty list of tags is not blank. Tags and board names take only the characters that the PRD names.",
  },
  histories: {
    arbitrary: fc.record<History>({
      field: fc.constantFrom(...FIELDS),
      call: fc.nat({ max: 2 }),
      character: fc.constantFrom<History["character"][]>(
        "letter",
        "letter",
        "emoji",
        "space",
      ),
      from: fc.constantFrom<History["from"][]>("limit", "limit", "nothing"),
      plus: fc.integer({ min: -2, max: 2 }),
    }),
    runs: 80,
    fixedSeeds: [71],
    states: [
      ...FIELDS.flatMap((field) => [
        ...CALLS[field].map((call) => `${field}: ${call}`),
        `${field}: at the limit`,
        `${field}: one over`,
        ...(field === "tag list" ? [] : [`${field}: blank`]),
      ]),
      "title: emoji at the limit",
      "description: emoji at the limit",
      "holder: emoji at the limit",
    ],
    constructed: FIELDS.flatMap((field) =>
      CALLS[field].flatMap((name, call) => [
        {
          name: `${field}: ${name}, at the limit`,
          enters: [`${field}: ${name}`, `${field}: at the limit`],
          build: (): History => at(field, { call }),
        },
        {
          name: `${field}: ${name}, one over`,
          enters: [`${field}: one over`],
          build: (): History => at(field, { call, plus: 1 }),
        },
        ...(field === "tag list"
          ? []
          : (["letter", "space"] as const).map((character) => ({
              name: `${field}: ${name}, ${character === "letter" ? "empty" : "only spaces"}`,
              enters: [`${field}: blank`],
              build: (): History =>
                at(field, {
                  call,
                  character,
                  from: "nothing",
                  plus: character === "letter" ? 0 : 2,
                }),
            }))),
        ...(field === "title" || field === "description" || field === "holder"
          ? [0, 1].map((plus) => ({
              name: `${field}: ${name}, emoji, ${plus ? "one over" : "at the limit"}`,
              enters: [`${field}: ${plus ? "one over" : "emoji at the limit"}`],
              build: (): History =>
                at(field, { call, character: "emoji", plus }),
            }))
          : []),
      ]),
    ),
    bases: 1,
    fixed: [
      { name: "a title at the limit", history: at("title") },
      { name: "a title over the limit", history: at("title", { plus: 1 }) },
    ],
  },
  resolve,
  model: accepted,
  reached,
  driver,
  check: (_plan, trace, ok) =>
    differs("crash", LAW, seen(trace, "crash"), undefined) ??
    differs(
      "answer",
      LAW,
      seen(trace, "answer"),
      ok ? "ok" : "invalid_input",
    ) ??
    (ok
      ? differs("kept", LAW, seen(trace, "kept"), true)
      : differs("changed", LAW, seen(trace, "changed"), false)) ??
    pass,
  calibrations: [
    {
      name: "a title at the limit is refused",
      law: LAW,
      history: { fixed: "a title at the limit" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "answer" ? { ...o, value: "invalid_input" } : o,
        ),
    },
    {
      name: "a refused title is stored",
      law: LAW,
      history: { fixed: "a title over the limit" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "changed" ? { ...o, value: true } : o,
        ),
    },
  ],
});
