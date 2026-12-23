// The confirmation flow of plan §4.7, shared by `board delete` and `ticket purge`.
import { Effect } from "effect";
import { ConfirmationRequired } from "../../client/errors.ts";
import type { Ctx } from "./context.ts";

export interface ConfirmOptions {
  /** `--yes` was given: proceed without asking. */
  readonly yes: boolean;
  /** `--json` was given: a question would end up inside the JSON. */
  readonly json: boolean;
  /** The command line without `--yes`, for example `kb ticket purge LPF1-2`. */
  readonly command: string;
  /** What will be lost, shown on a terminal before the prompt. Called only when asking. */
  // biome-ignore lint/suspicious/noExplicitAny: the error channel is open (tagged errors and defects)
  readonly detail: () => Effect.Effect<string, any>;
}

/**
 * Returns true when the caller may go ahead. With `--json` or without a terminal,
 * it needs `--yes` or fails with `confirmation_required` before `detail` is called. On a
 * terminal it prints `detail`, asks `Delete? [y/N] ` and accepts only y/yes.
 */
export const confirm = (
  ctx: Ctx,
  options: ConfirmOptions,
  // biome-ignore lint/suspicious/noExplicitAny: the error channel is open (tagged errors and defects)
): Effect.Effect<boolean, any> =>
  Effect.gen(function* () {
    if (options.yes) return true;
    if (options.json || !ctx.io.tty)
      return yield* Effect.fail(
        new ConfirmationRequired({ command: `${options.command} --yes` }),
      );
    const detail = yield* options.detail();
    ctx.io.stdout(`${detail.replace(/\n+$/, "")}\n`);
    ctx.io.stdout("Delete? [y/N] ");
    const answer = Buffer.from(
      (ctx.io.stdin.read() ?? "") as Uint8Array,
    ).toString();
    const agreed = /^\s*(y|yes)\s*$/i.test(answer.split("\n", 1).join());
    if (!agreed) ctx.io.stdout("Cancelled.\n");
    return agreed;
  });
