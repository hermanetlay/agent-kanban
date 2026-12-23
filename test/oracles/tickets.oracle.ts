/**
 * This oracle owns three promises about tickets: the revision tells whether a
 * ticket's text changed, deleting a tag reaches exactly the tickets that have
 * it, and a ticket number is given out once. It owns `updateInTx`,
 * `applyUpdate`, `updateFromMarkdownInTx`, `createInTx`, `archive` and `purge`
 * in `src/core/tickets.ts`, and `src/core/tags.ts`.
 *
 * ```ts
 * update({ id, title: "New" }).rev // → 2; the same call again: still 2
 * move({ id, column: "done" }).rev // → still 2
 * tags.delete({ tag: "ui", replace_with: "web" }) // → every ticket with `ui` has `web`, and a new revision
 * tags.delete({ tag: "ui" }) // → refused with `tag_in_use` while a ticket with it is claimed
 * create({ title: "Next" }).id // → OB1-4, also after OB1-3 was purged
 * ```
 *
 * A person edits an exported file while agents keep working. The revision is the
 * only sign that the text changed in between: when it stays the same, the edit
 * overwrites the change, and when it goes up for a move, a good edit is refused.
 * Agents and commits refer to tickets by number, so a number that comes back
 * makes old notes point to other work.
 *
 * Revisions: for every change to a ticket, its revision goes up by one if its
 * title, description or tags changed, and otherwise stays the same. Authority:
 * Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR12 and FR13b.
 *
 * Tag delete: for every tag delete, exactly the tickets with that tag lose it or
 * get the replacement, unless one of them is claimed; then nothing changes.
 * Authority: Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR13
 * to FR13d.
 *
 * Ticket numbers: for every sequence of creates and purges, each board numbers
 * its tickets 1, 2, 3 and so on, and never reuses a number. Authority: Decision
 * by Hermanet Lay (GitHub hermanetlay), 2026-12-23; PRD FR6 and FR10.
 *
 * The model of a ticket is its title, description and set of tags, and the
 * revision counts how often those became different. The model of a tag is the
 * set of tickets that have it. The model of the numbers is one counter per
 * board. The driver opens every ticket after every call, and compares the ticket
 * that a call returns too. For a tag delete it also lists the tags of both boards.
 *
 * Limits: a call that adds and removes the same tag is not generated. When a tag
 * delete breaks two rules, either error is right. The order of the tickets that
 * a tag delete returns is free. What a description looks like after it is stored
 * is owned by `markdown.oracle.ts`. Two creates at the same moment, and deleting
 * a whole board, are not checked here.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import fc from "fast-check";
import { Claims } from "../../src/core/claims.ts";
import { Links } from "../../src/core/links.ts";
import { Tags } from "../../src/core/tags.ts";
import { Tickets } from "../../src/core/tickets.ts";
import {
  BOARDS,
  outcome,
  pick,
  type Refusal,
  type Run,
  seen,
  type Trace,
  world,
} from "./world.ts";

const TAGS = ["a", "b", "c", "d"] as const;
type Tag = (typeof TAGS)[number];

const tagsArb = fc.subarray<Tag>([...TAGS]);

// ---------------------------------------------------------------------------
// Revisions: histories and model
// ---------------------------------------------------------------------------

/** Changes of the text, and changes of anything else. */
type Change =
  | {
      readonly kind: "edit";
      readonly ticket: number;
      readonly title: string | null;
      readonly body: string | null;
      readonly add: Tag | null;
      readonly remove: Tag | null;
    }
  | {
      readonly kind: "import";
      readonly ticket: number;
      readonly title: string | null;
      readonly body: string;
      readonly tags: readonly Tag[] | null;
    }
  /** Adds the tags `x1`, `x2` and so on, up to this many. */
  | {
      readonly kind: "many tags";
      readonly ticket: number;
      readonly count: number;
    }
  | {
      readonly kind: "delete tag";
      readonly tag: Tag;
      readonly replace: Tag | null;
    }
  | { readonly kind: (typeof QUIET)[number]; readonly ticket: number };

/** Changes that leave the text alone. */
const QUIET = [
  "move",
  "reorder",
  "claim",
  "release",
  "link",
  "unlink",
  "archive",
] as const;

interface Text {
  readonly title: string;
  readonly body: string;
  /** In alphabetical order. */
  readonly tags: readonly string[];
  readonly rev: number;
}

interface RevisionStep {
  readonly tickets: readonly Text[];
  readonly state: string;
  /** The ticket that the call answers with, if it does. */
  readonly returned: Text | undefined;
}

/** The two tickets every history starts with. */
const START: readonly Text[] = [
  { title: "One", body: "", tags: ["a"], rev: 1 },
  { title: "Two", body: "Text", tags: ["a", "b"], rev: 1 },
];

const TITLES = ["One", "Two"] as const;
const BODIES = ["", "Text"] as const;

/** The most tags a ticket can have (FR7). */
const MAX_TAGS = 20;
const manyTags = (count: number) =>
  Array.from({ length: count }, (_, i) => `x${i + 1}`);

const sorted = (tags: readonly string[]) => [...new Set(tags)].sort();

/** The text after a change, and the revision that goes with it. */
const rewrite = (old: Text, next: Omit<Text, "rev">): Text => {
  const same =
    old.title === next.title &&
    old.body === next.body &&
    old.tags.join() === sorted(next.tags).join();
  return {
    ...next,
    tags: sorted(next.tags),
    rev: same ? old.rev : old.rev + 1,
  };
};

const withTag = (
  tags: readonly string[],
  add: Tag | null,
  remove: Tag | null,
) => [...tags.filter((t) => t !== remove), ...(add === null ? [] : [add])];

/** The calls that answer with the ticket as it is afterwards. */
const RETURNS = new Set([
  "edit",
  "many tags",
  "import",
  "move",
  "reorder",
  "archive",
]);

const revisionModel = (changes: readonly Change[]): RevisionStep[] => {
  let tickets = START;
  const claimed = new Set<number>();
  const archived = new Set<number>();
  return changes.map((change) => {
    const before = tickets;
    let state: string = change.kind;
    let returned: Text | undefined;
    if (change.kind === "delete tag") {
      const { tag, replace } = change;
      const having = tickets.flatMap((t, i) =>
        t.tags.includes(tag) ? [i] : [],
      );
      if (replace === tag || having.some((i) => claimed.has(i)))
        state = "delete tag, refused";
      else
        tickets = tickets.map((t, i) =>
          having.includes(i)
            ? rewrite(t, { ...t, tags: withTag(t.tags, replace, tag) })
            : t,
        );
    } else {
      const { ticket } = change;
      let refused = false;
      const set = (next: (old: Text) => Partial<Text>) => {
        const old = before[ticket] as Text;
        const now = rewrite(old, { ...old, ...next(old) });
        refused = now.tags.length > MAX_TAGS;
        if (!refused) tickets = before.map((t, i) => (i === ticket ? now : t));
      };
      if (change.kind === "edit")
        set((old) => ({
          title: change.title ?? old.title,
          body: change.body ?? old.body,
          tags: withTag(old.tags, change.add, change.remove),
        }));
      if (change.kind === "import")
        set((old) => ({
          title: change.title ?? old.title,
          body: change.body,
          tags: change.tags ?? old.tags,
        }));
      if (change.kind === "many tags")
        set((old) => ({ tags: [...old.tags, ...manyTags(change.count)] }));
      if (change.kind === "claim") claimed.add(ticket);
      if (change.kind === "release") claimed.delete(ticket);
      const moves = change.kind === "move" || change.kind === "reorder";
      if (change.kind === "archive") archived.add(ticket);
      // An archived ticket cannot be moved.
      if (
        RETURNS.has(change.kind) &&
        !refused &&
        !(moves && archived.has(ticket))
      )
        returned = tickets[ticket];
      if (refused) state = "too many tags";
      else if (change.kind === "edit" || change.kind === "import") {
        const [old, now] = [before[ticket] as Text, tickets[ticket] as Text];
        const parts = [
          ...(old.title === now.title ? [] : ["title"]),
          ...(old.body === now.body ? [] : ["description"]),
          ...(old.tags.join() === now.tags.join() ? [] : ["tags"]),
        ];
        state = `${change.kind}: ${parts.length > 1 ? "more than one part" : (parts[0] ?? "nothing new")}`;
      }
    }
    return { tickets, state, returned };
  });
};

// ---------------------------------------------------------------------------
// Revisions: the driver
// ---------------------------------------------------------------------------

const textOf = ({ title, body, tags, rev }: Text): Text => ({
  title,
  body,
  tags,
  rev,
});

const makeChange = (
  change: Change,
  ids: readonly string[],
  /** Called with the ticket that a call returns. */
  returned: (ticket: Text) => void,
): Run<string> =>
  Effect.gen(function* () {
    const answer = (call: Run<Text>) =>
      outcome(Effect.map(call, (ticket) => returned(textOf(ticket))));
    const tickets = yield* Tickets;
    const claims = yield* Claims;
    if (change.kind === "delete tag")
      return yield* outcome(
        (yield* Tags).delete({
          board: BOARDS[0],
          tag: change.tag,
          ...(change.replace === null ? {} : { replace_with: change.replace }),
        }),
      );
    const id = pick(ids, change.ticket);
    const ends = { from: id, type: "blocks", to: pick(ids, change.ticket + 1) };
    switch (change.kind) {
      case "edit":
        return yield* answer(
          tickets.update({
            id,
            ...(change.title === null ? {} : { title: change.title }),
            ...(change.body === null ? {} : { body: change.body }),
            ...(change.add === null
              ? {}
              : { tags_add: [change.add.toUpperCase()] }),
            ...(change.remove === null ? {} : { tags_remove: [change.remove] }),
          }),
        );
      case "many tags":
        return yield* answer(
          tickets.update({ id, tags_add: manyTags(change.count) }),
        );
      case "import":
        return yield* answer(
          Effect.map(
            tickets.updateFromMarkdown({
              id,
              text: [
                "---",
                `id: ${id}`,
                ...(change.title === null ? [] : [`title: ${change.title}`]),
                ...(change.tags === null
                  ? []
                  : [`tags: [${change.tags.toReversed().join(", ")}]`]),
                "---",
                change.body,
              ].join("\n"),
            }),
            ({ ticket }) => ticket,
          ),
        );
      case "move":
        return yield* answer(tickets.move({ id, column: "review" }));
      case "reorder":
        return yield* answer(tickets.move({ id }));
      case "claim":
        return yield* outcome(claims.claim({ id, holder: "ann" }));
      case "release":
        return yield* outcome(claims.release({ id, holder: "ann" }));
      case "link":
        return yield* outcome((yield* Links).link(ends));
      case "unlink":
        return yield* outcome((yield* Links).unlink(ends));
      case "archive":
        return yield* answer(tickets.archive({ id }));
    }
  });

const revisionDriver = (
  changes: readonly Change[],
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      const ids: string[] = [];
      for (const { title, body, tags } of START)
        ids.push(
          (yield* tickets.create({ board: BOARDS[0], title, body, tags })).id,
        );
      for (const [i, change] of changes.entries()) {
        yield* TestClock.adjust("1 minute");
        observe(
          `answer-${i}`,
          yield* makeChange(change, ids, (ticket) =>
            observe(`returned-${i}`, ticket),
          ),
        );
        const texts: Text[] = [];
        for (const id of ids) {
          texts.push(textOf(yield* tickets.get({ id })));
        }
        observe(`tickets-${i}`, texts);
      }
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

// ---------------------------------------------------------------------------
// Revisions: the oracle
// ---------------------------------------------------------------------------

const REVISION_LAW = "revisions";

const REVISION_STATES = [
  ...["edit", "import"].flatMap((kind) =>
    ["title", "description", "tags", "more than one part", "nothing new"].map(
      (part) => `${kind}: ${part}`,
    ),
  ),
  "many tags",
  "too many tags",
  "delete tag",
  "delete tag, refused",
  ...QUIET,
];

const edit = (part: Partial<Extract<Change, { kind: "edit" }>>): Change => ({
  kind: "edit",
  ticket: 0,
  title: null,
  body: null,
  add: null,
  remove: null,
  ...part,
});
const imported = (
  part: Partial<Extract<Change, { kind: "import" }>>,
): Change => ({
  kind: "import",
  ticket: 0,
  title: null,
  body: "",
  tags: null,
  ...part,
});

const ticketArb = fc.nat({ max: 1 });
const maybe = <T>(values: readonly T[]) => fc.constantFrom(null, ...values);

oracleProperty({
  id: "tickets-revisions",
  owns: [
    "src/core/tickets.ts#updateInTx",
    "src/core/tickets.ts#applyUpdate",
    "src/core/tickets.ts#updateFromMarkdownInTx",
    "src/core/tickets.ts#archive",
    "src/core/tags.ts",
  ],
  law: {
    statement:
      "For every change to a ticket, its revision goes up by one if its title, description or tags changed, and otherwise stays the same.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR12, FR13b.",
    limits:
      "A call that adds and removes the same tag is not generated. Refused edits are owned by markdown.oracle.ts.",
  },
  histories: {
    arbitrary: fc.array(
      fc.oneof(
        {
          weight: 3,
          arbitrary: fc
            .record({
              kind: fc.constant("edit" as const),
              ticket: ticketArb,
              title: maybe(TITLES),
              body: maybe(BODIES),
              add: maybe(TAGS),
              remove: maybe(TAGS),
            })
            .filter(({ add, remove }) => add === null || add !== remove),
        },
        {
          weight: 2,
          arbitrary: fc.record({
            kind: fc.constant("import" as const),
            ticket: ticketArb,
            title: maybe(TITLES),
            body: fc.constantFrom(...BODIES),
            tags: fc.option(tagsArb),
          }),
        },
        {
          weight: 1,
          arbitrary: fc.record({
            kind: fc.constant("many tags" as const),
            ticket: ticketArb,
            count: fc.integer({ min: 16, max: 20 }),
          }),
        },
        {
          weight: 1,
          arbitrary: fc.record({
            kind: fc.constant("delete tag" as const),
            tag: fc.constantFrom(...TAGS),
            replace: maybe(TAGS),
          }),
        },
        {
          weight: 2,
          arbitrary: fc.record({
            kind: fc.constantFrom(...QUIET),
            ticket: ticketArb,
          }),
        },
      ),
      { maxLength: 12 },
    ),
    runs: 80,
    fixedSeeds: [83],
    states: REVISION_STATES,
    constructed: [
      {
        name: "each part of the text, and then the same again",
        enters: [
          "edit: title",
          "edit: description",
          "edit: tags",
          "edit: more than one part",
          "edit: nothing new",
        ],
        build: (): Change[] => [
          edit({ title: "Two" }),
          edit({ title: "Two" }),
          edit({ body: "Text" }),
          edit({ body: "Text" }),
          edit({ add: "b" }),
          edit({ add: "b" }),
          edit({ remove: "a" }),
          edit({ remove: "a" }),
          edit({ add: "c", remove: "b" }),
          edit({ title: "One", body: "", add: "a" }),
          edit({}),
        ],
      },
      {
        name: "each part of the text from a file",
        enters: [
          "import: title",
          "import: description",
          "import: tags",
          "import: more than one part",
          "import: nothing new",
        ],
        build: (): Change[] => [
          imported({ title: "Two" }),
          imported({ title: "Two", tags: ["a"] }),
          imported({ body: "Text" }),
          imported({ body: "Text", tags: ["a", "b"] }),
          imported({ body: "Text", tags: ["b", "c"] }),
          imported({ title: "One", tags: [] }),
        ],
      },
      {
        name: "20 tags, and one more",
        enters: ["many tags", "too many tags"],
        build: (): Change[] => [
          { kind: "many tags", ticket: 0, count: 20 },
          { kind: "many tags", ticket: 0, count: 19 },
          { kind: "many tags", ticket: 0, count: 19 },
          { kind: "many tags", ticket: 0, count: 20 },
        ],
      },
      {
        name: "changes that are not text",
        enters: [...QUIET],
        build: (): Change[] => QUIET.map((kind) => ({ kind, ticket: 0 })),
      },
      {
        name: "a tag deleted, replaced and refused",
        enters: ["delete tag", "delete tag, refused"],
        build: (): Change[] => [
          { kind: "delete tag", tag: "a", replace: "b" },
          { kind: "claim", ticket: 1 },
          { kind: "delete tag", tag: "b", replace: null },
          { kind: "release", ticket: 1 },
          { kind: "archive", ticket: 0 },
          { kind: "delete tag", tag: "b", replace: null },
          { kind: "delete tag", tag: "c", replace: null },
        ],
      },
    ],
    bases: 1,
    fixed: [
      { name: "a new title", history: [edit({ title: "Two" })] },
      { name: "a move", history: [{ kind: "move", ticket: 0 }] },
    ],
  },
  model: revisionModel,
  reached: (changes) => [
    ...new Set(revisionModel(changes).map(({ state }) => state)),
  ],
  driver: revisionDriver,
  check: (_changes, trace, steps) => {
    const crash = differs(
      "crash",
      REVISION_LAW,
      seen(trace, "crash"),
      undefined,
    );
    if (crash) return crash;
    for (const [i, { tickets, state, returned }] of steps.entries()) {
      const wrong =
        (/^(edit|import|many|too many)/.test(state)
          ? differs(
              `answer-${i}`,
              REVISION_LAW,
              seen(trace, `answer-${i}`),
              state === "too many tags" ? "invalid_input" : "ok",
            )
          : undefined) ??
        differs(
          `returned-${i}`,
          REVISION_LAW,
          seen(trace, `returned-${i}`),
          returned,
        ) ??
        differs(
          `tickets-${i}`,
          REVISION_LAW,
          seen(trace, `tickets-${i}`),
          tickets,
        );
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "a new title keeps the revision",
      law: REVISION_LAW,
      history: { fixed: "a new title" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "tickets-0"
            ? {
                ...o,
                value: (o.value as Text[]).map((t) => ({ ...t, rev: 1 })),
              }
            : o,
        ),
    },
    {
      name: "a move gives a new revision",
      law: REVISION_LAW,
      history: { fixed: "a move" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "tickets-0"
            ? {
                ...o,
                value: (o.value as Text[]).map((t) => ({ ...t, rev: 2 })),
              }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Tag delete: histories and model
// ---------------------------------------------------------------------------

const CLAIMS = ["none", "stale", "fresh"] as const;

interface Tagged {
  readonly board: number;
  readonly tags: readonly Tag[];
  readonly claim: (typeof CLAIMS)[number];
  readonly archived: boolean;
}

interface TagDelete {
  readonly board: number;
  readonly tag: Tag;
  readonly replace: Tag | null;
  /** Tags are written in capitals; they are stored in lowercase. */
  readonly capitals: boolean;
}

interface TagHistory {
  readonly tickets: readonly Tagged[];
  readonly deletes: readonly TagDelete[];
}

interface TagAnswer {
  readonly error: string | null;
  /** The tickets that changed, or the claimed ones that are in the way. */
  readonly tickets: readonly number[];
}

interface TagStep {
  readonly answers: readonly TagAnswer[];
  readonly tags: readonly (readonly string[])[];
  readonly states: readonly string[];
}

const tagModel = ({ tickets, deletes }: TagHistory): TagStep[] => {
  let tags = tickets.map((t) => sorted(t.tags));
  return deletes.map(({ board, tag, replace }) => {
    const having = tickets.flatMap((t, i) =>
      t.board === board && tags[i]?.includes(tag) ? [i] : [],
    );
    const held = having.filter((i) => tickets[i]?.claim !== "none");
    const answers: TagAnswer[] = [
      ...(having.length === 0 ? [{ error: "tag_not_found", tickets: [] }] : []),
      ...(replace === tag ? [{ error: "invalid_input", tickets: [] }] : []),
      ...(held.length > 0 ? [{ error: "tag_in_use", tickets: held }] : []),
    ];
    if (answers.length > 0)
      return {
        answers,
        tags,
        states: [
          held.some((i) => tickets[i]?.claim === "stale")
            ? "a stale claim in the way"
            : held.length > 0
              ? "a claim in the way"
              : having.length === 0
                ? "an unknown tag"
                : "replaced by itself",
        ],
      };
    const old = tags;
    tags = tags.map((t, i) =>
      having.includes(i) ? sorted(withTag(t, replace, tag)) : t,
    );
    const some = (test: (i: number) => boolean) => having.some(test);
    return {
      answers: [{ error: null, tickets: having }],
      tags,
      states: [
        replace === null ? "deleted" : "replaced",
        ...(replace !== null && some((i) => old[i]?.includes(replace) === true)
          ? ["replaced by a tag it has"]
          : []),
        ...(some((i) => tickets[i]?.archived === true)
          ? ["an archived ticket"]
          : []),
        ...(old.some((t, i) => !having.includes(i) && t.includes(tag))
          ? ["the same tag on the other board"]
          : []),
      ],
    };
  });
};

const tagDriver = (
  { tickets: plan, deletes }: TagHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> =>
  world(
    Effect.gen(function* () {
      const tickets = yield* Tickets;
      const claims = yield* Claims;
      const tags = yield* Tags;
      const ids: string[] = [];
      for (const { board, tags: own } of plan)
        ids.push(
          (yield* tickets.create({
            board: pick(BOARDS, board),
            title: "A ticket",
            tags: own,
          })).id,
        );
      for (const age of ["stale", "fresh"] as const) {
        for (const [i, { claim }] of plan.entries())
          if (claim === age)
            yield* claims.claim({ id: pick(ids, i), holder: `agent-${i}` });
        if (age === "stale") yield* TestClock.adjust("1 hour");
      }
      for (const [i, { archived }] of plan.entries())
        if (archived) yield* tickets.archive({ id: pick(ids, i) });

      const numbers = (found: readonly string[]) =>
        found.map((id) => ids.indexOf(id)).sort((a, b) => a - b);
      for (const [i, { board, tag, replace, capitals }] of deletes.entries()) {
        const spell = (t: string) => (capitals ? t.toUpperCase() : t);
        observe(
          `answer-${i}`,
          yield* Effect.match(
            tags.delete({
              board: pick(BOARDS, board),
              tag: spell(tag),
              ...(replace === null ? {} : { replace_with: spell(replace) }),
            }),
            {
              onSuccess: (changed): TagAnswer => ({
                error: null,
                tickets: numbers(changed.map((t) => t.id)),
              }),
              onFailure: (
                e: Refusal & {
                  tickets?: ReadonlyArray<{ ticket: string; holder: string }>;
                },
              ): TagAnswer => ({
                error: e.code ?? e._tag,
                tickets: numbers(
                  (e.tickets ?? [])
                    .filter(
                      (t) => t.holder === `agent-${ids.indexOf(t.ticket)}`,
                    )
                    .map((t) => t.ticket),
                ),
              }),
            },
          ),
        );
        const shown: (readonly string[])[] = [];
        for (const id of ids) shown.push((yield* tickets.get({ id })).tags);
        observe(`tags-${i}`, shown);
        const lists: string[][] = [];
        for (const each of BOARDS)
          lists.push(
            (yield* tags.list({ board: each })).map(
              (t) => `${t.name}: ${t.tickets}`,
            ),
          );
        observe(`lists-${i}`, lists);
      }
    }),
  ).catch((error: unknown) => {
    observe("crash", String(error));
  });

/** The tags of each board, with how many tickets have them. */
const listsOf = (
  { tickets }: TagHistory,
  tags: readonly (readonly string[])[],
): string[][] =>
  BOARDS.map((_, board) =>
    TAGS.flatMap((tag) => {
      const count = tickets.filter(
        (t, i) => t.board === board && tags[i]?.includes(tag),
      ).length;
      return count === 0 ? [] : [`${tag}: ${count}`];
    }),
  );

// ---------------------------------------------------------------------------
// Tag delete: the oracle
// ---------------------------------------------------------------------------

const TAG_LAW = "tag delete";

const TAG_STATES = [
  "deleted",
  "replaced",
  "replaced by a tag it has",
  "an archived ticket",
  "the same tag on the other board",
  "a claim in the way",
  "a stale claim in the way",
  "an unknown tag",
  "replaced by itself",
] as const;

const tagged = (
  tags: readonly Tag[],
  choice: Partial<Tagged> = {},
): Tagged => ({ board: 0, tags, claim: "none", archived: false, ...choice });

const drop = (
  tag: Tag,
  replace: Tag | null = null,
  capitals = false,
): TagDelete => ({ board: 0, tag, replace, capitals });

oracleProperty({
  id: "tickets-tag-delete",
  owns: ["src/core/tags.ts"],
  law: {
    statement:
      "For every tag delete, exactly the tickets with that tag lose it or get the replacement, unless one of them is claimed; then nothing changes.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR13 to FR13d.",
    limits:
      "When a delete breaks two rules, either error is right. The order of the returned tickets is free. Malformed tag names are not generated.",
  },
  histories: {
    arbitrary: fc.record<TagHistory>({
      tickets: fc.array(
        fc.record<Tagged>({
          board: fc.nat({ max: 1 }),
          tags: tagsArb,
          claim: fc.constantFrom<Tagged["claim"][]>("none", "none", ...CLAIMS),
          archived: fc.boolean(),
        }),
        { maxLength: 6 },
      ),
      deletes: fc.array(
        fc.record<TagDelete>({
          board: fc.nat({ max: 1 }),
          tag: fc.constantFrom<Tag[]>(...TAGS),
          replace: maybe(TAGS),
          capitals: fc.boolean(),
        }),
        { maxLength: 6 },
      ),
    }),
    runs: 80,
    fixedSeeds: [89],
    states: [...TAG_STATES],
    constructed: [
      {
        name: "deleted, replaced, and replaced by a tag it has",
        enters: [
          "deleted",
          "replaced",
          "replaced by a tag it has",
          "an archived ticket",
          "the same tag on the other board",
          "an unknown tag",
          "replaced by itself",
        ],
        build: (): TagHistory => ({
          tickets: [
            tagged(["a", "b"]),
            tagged(["a"], { archived: true }),
            tagged(["b", "c"]),
            tagged(["a", "b"], { board: 1 }),
          ],
          deletes: [
            drop("a", "a"),
            drop("a", "b"),
            drop("a"),
            drop("c", "d", true),
            drop("b", null, true),
          ],
        }),
      },
      ...(["fresh", "stale"] as const).map((claim) => ({
        name: `a ${claim} claim in the way`,
        enters: [
          claim === "fresh" ? "a claim in the way" : "a stale claim in the way",
        ],
        build: (): TagHistory => ({
          tickets: [
            tagged(["a"]),
            tagged(["a"], { claim }),
            tagged(["a", "b"], { claim, archived: true }),
          ],
          deletes: [drop("a"), drop("a", "c"), drop("b")],
        }),
      })),
      {
        name: "claims that are not in the way",
        enters: ["deleted", "the same tag on the other board"],
        build: (): TagHistory => ({
          tickets: [
            tagged(["a"]),
            tagged(["b"], { claim: "fresh" }),
            tagged(["a"], { claim: "fresh", board: 1 }),
          ],
          deletes: [drop("a")],
        }),
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "one of two tickets has the tag",
        history: {
          tickets: [tagged(["a"]), tagged(["b"])],
          deletes: [drop("a", "c")],
        },
      },
    ],
  },
  model: tagModel,
  reached: (history) => [
    ...new Set(tagModel(history).flatMap(({ states }) => states)),
  ],
  driver: tagDriver,
  check: (history, trace, steps) => {
    const crash = differs("crash", TAG_LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, { answers, tags }] of steps.entries()) {
      const answer = seen(trace, `answer-${i}`);
      const owed =
        answers.find((a) => a.error === (answer as TagAnswer).error) ??
        answers[0];
      const wrong =
        differs(`answer-${i}`, TAG_LAW, answer, owed) ??
        differs(`tags-${i}`, TAG_LAW, seen(trace, `tags-${i}`), tags) ??
        differs(
          `lists-${i}`,
          TAG_LAW,
          seen(trace, `lists-${i}`),
          listsOf(history, tags),
        );
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "a ticket without the tag gets the replacement",
      law: TAG_LAW,
      history: { fixed: "one of two tickets has the tag" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "tags-0" ? { ...o, value: [["c"], ["b", "c"]] } : o,
        ),
    },
    {
      name: "the tag stays",
      law: TAG_LAW,
      history: { fixed: "one of two tickets has the tag" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "tags-0" ? { ...o, value: [["a"], ["b"]] } : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Ticket numbers: histories, model and driver
// ---------------------------------------------------------------------------

/** Each makes a create fail in its own way. */
const WRONGS = [
  "column",
  "column type",
  "link",
  "neighbour",
  "two neighbours",
] as const;

type NumberOp =
  | {
      readonly kind: "create";
      readonly board: number;
      /** From fields or from a markdown file. */
      readonly file: boolean;
      /** What makes the call fail, if anything. */
      readonly wrong: null | (typeof WRONGS)[number];
    }
  /** Numbers pick from the tickets so far (`pick % length`). */
  | { readonly kind: "purge" | "archive"; readonly ticket: number };

interface NumberStep {
  /** The ID of a new ticket, or null when none is made. */
  readonly id: string | null;
  /** What a purge or an archive returned. */
  readonly removed: string | null;
  /** Every ticket that is still there. */
  readonly there: readonly string[];
  readonly state: string;
}

const numberModel = (ops: readonly NumberOp[]): NumberStep[] => {
  const last = BOARDS.map(() => 0);
  const made: string[] = [];
  const purged = new Set<string>();
  let state = "";
  return ops.map((op) => {
    let id: string | null = null;
    let removed: string | null = null;
    if (op.kind === "create") {
      const { board, wrong } = op;
      if (wrong === null) {
        last[board] = (last[board] as number) + 1;
        id = `${pick(BOARDS, board)}-${last[board]}`;
        const newest = made.findLast((m) => m.startsWith(pick(BOARDS, board)));
        state =
          newest !== undefined && purged.has(newest)
            ? "a create after the newest was purged"
            : op.file
              ? "a create from a file"
              : "a create";
        made.push(id);
      } else state = `a failed create: ${wrong}`;
    } else if (made.length === 0) state = "nothing to remove";
    else {
      const ticket = pick(made, op.ticket);
      state = op.kind;
      removed = purged.has(ticket) ? "ticket_not_found" : ticket;
      if (op.kind === "purge") purged.add(ticket);
    }
    return { id, removed, there: made.filter((m) => !purged.has(m)), state };
  });
};

/** `open` is an active ticket on the board, if there is one. */
const createCall = (
  op: Extract<NumberOp, { kind: "create" }>,
  open: string | undefined,
) =>
  Effect.gen(function* () {
    const tickets = yield* Tickets;
    const board = pick(BOARDS, op.board);
    const missing = `${board}-999`;
    const near = {
      neighbour: { before: missing },
      "two neighbours": { before: open ?? missing, after: open ?? missing },
    };
    // A column in a file is always text.
    if (op.file && op.wrong !== "column type") {
      const text = [
        "---",
        "title: A ticket",
        ...(op.wrong === "column" ? ["column: nowhere"] : []),
        ...(op.wrong === "link"
          ? ["links:", `  - {type: blocks, to: ${missing}}`]
          : []),
        "---",
        "",
      ].join("\n");
      const place =
        op.wrong === "neighbour" || op.wrong === "two neighbours"
          ? near[op.wrong]
          : {};
      return (yield* tickets.createFromMarkdown({ board, text, ...place }))
        .ticket;
    }
    const wrong = {
      column: { column: "nowhere" },
      "column type": { column: 5 as unknown as string },
      link: { links: [{ type: "blocks", to: missing }] },
      ...near,
    };
    return yield* tickets.create({
      board,
      title: "A ticket",
      ...(op.wrong === null ? {} : wrong[op.wrong]),
    });
  });

const NUMBER_LAW = "ticket numbers";

const NUMBER_STATES = [
  "a create",
  "a create from a file",
  "a create after the newest was purged",
  ...WRONGS.map((wrong) => `a failed create: ${wrong}`),
  "purge",
  "archive",
  "nothing to remove",
];

const make = (
  board = 0,
  wrong: null | (typeof WRONGS)[number] = null,
  file = false,
): NumberOp => ({ kind: "create", board, file, wrong });

oracleProperty({
  id: "tickets-numbers",
  owns: ["src/core/tickets.ts#createInTx", "src/core/tickets.ts#purge"],
  law: {
    statement:
      "For every sequence of creates and purges, each board numbers its tickets 1, 2, 3 and so on, and never reuses a number.",
    authority:
      "Decision by Hermanet Lay (GitHub hermanetlay), 2026-12-23. PRD FR6, FR10.",
    limits:
      "One call at a time; two creates at the same moment are not checked. Deleting a whole board is not generated.",
  },
  histories: {
    arbitrary: fc.array(
      fc.oneof(
        {
          weight: 3,
          arbitrary: fc.record({
            kind: fc.constant("create" as const),
            board: fc.nat({ max: 1 }),
            file: fc.boolean(),
            wrong: fc.constantFrom(null, null, null, null, null, ...WRONGS),
          }) as fc.Arbitrary<NumberOp>,
        },
        {
          weight: 2,
          arbitrary: fc.record({
            kind: fc.constantFrom("purge" as const, "archive" as const),
            ticket: fc.nat({ max: 9 }),
          }) as fc.Arbitrary<NumberOp>,
        },
      ),
      { maxLength: 14 },
    ),
    runs: 60,
    fixedSeeds: [97],
    states: NUMBER_STATES,
    constructed: [
      {
        name: "the newest ticket is purged, on each board",
        enters: [
          "a create",
          "a create after the newest was purged",
          "purge",
          "nothing to remove",
        ],
        build: (): NumberOp[] => [
          { kind: "purge", ticket: 0 },
          make(),
          make(1),
          make(),
          { kind: "purge", ticket: 2 },
          make(),
          { kind: "purge", ticket: 1 },
          make(1),
        ],
      },
      {
        name: "creates that fail take no number",
        enters: [
          ...WRONGS.map((wrong) => `a failed create: ${wrong}`),
          "a create from a file",
          "archive",
        ],
        build: (): NumberOp[] => [
          make(0, "link"),
          make(0, null, true),
          make(0, "column"),
          make(0, "link", true),
          make(0, "column", true),
          make(0, "column type"),
          make(0, "neighbour"),
          make(0, "two neighbours"),
          make(0, "neighbour", true),
          make(0, "two neighbours", true),
          make(0, null, true),
          { kind: "archive", ticket: 0 },
          make(),
        ],
      },
    ],
    bases: 1,
    fixed: [
      {
        name: "purged and created",
        history: [make(), { kind: "purge", ticket: 0 }, make()],
      },
    ],
  },
  model: numberModel,
  reached: (ops) => [...new Set(numberModel(ops).map(({ state }) => state))],
  driver: (ops, observe) =>
    world(
      Effect.gen(function* () {
        const tickets = yield* Tickets;
        const made: string[] = [];
        for (const [i, op] of ops.entries()) {
          let id: string | null = null;
          let removed: string | null = null;
          if (op.kind === "create") {
            let open: string | undefined;
            for (const each of made)
              if (
                each.startsWith(pick(BOARDS, op.board)) &&
                (yield* Effect.match(tickets.get({ id: each }), {
                  onSuccess: (view) => !view.archived,
                  onFailure: () => false,
                }))
              )
                open = each;
            const view = yield* Effect.match(createCall(op, open), {
              onSuccess: (ticket) => ticket,
              onFailure: () => null,
            });
            if (view !== null) {
              id = `${view.board}-${view.number}` === view.id ? view.id : "?";
              made.push(view.id);
            }
          } else if (made.length > 0) {
            const call: Run<string> =
              op.kind === "purge"
                ? tickets.purge({ id: pick(made, op.ticket) })
                : Effect.map(
                    tickets.archive({ id: pick(made, op.ticket) }),
                    (view) => (view.archived ? view.id : "not archived"),
                  );
            removed = yield* Effect.match(call, {
              onSuccess: (gone) => gone,
              onFailure: (e: Refusal) => e.code ?? e._tag,
            });
          }
          observe(`id-${i}`, id);
          observe(`removed-${i}`, removed);
          const there: string[] = [];
          for (const each of made)
            if ((yield* outcome(tickets.get({ id: each }))) === "ok")
              there.push(each);
          observe(`there-${i}`, there);
        }
      }),
    ).catch((error: unknown) => {
      observe("crash", String(error));
    }),
  check: (_ops, trace, steps) => {
    const crash = differs("crash", NUMBER_LAW, seen(trace, "crash"), undefined);
    if (crash) return crash;
    for (const [i, { id, removed, there }] of steps.entries()) {
      const wrong =
        differs(`id-${i}`, NUMBER_LAW, seen(trace, `id-${i}`), id) ??
        differs(
          `removed-${i}`,
          NUMBER_LAW,
          seen(trace, `removed-${i}`),
          removed,
        ) ??
        differs(`there-${i}`, NUMBER_LAW, seen(trace, `there-${i}`), there);
      if (wrong) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the number comes back",
      law: NUMBER_LAW,
      history: { fixed: "purged and created" },
      corrupt: (trace: Trace) =>
        trace.map((o) =>
          o.checkpoint === "id-2" ? { ...o, value: `${BOARDS[0]}-1` } : o,
        ),
    },
  ],
});
