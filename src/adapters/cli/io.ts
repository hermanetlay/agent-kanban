import type { Layer } from "effect";
import type { KanbanClient } from "../../client/index.ts";

export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
  /** true: readable text. false: JSON. */
  tty: boolean;
  /** Lazy: never call `read` unless the command needs stdin. */
  stdin: { read(size?: number): string | null };
  /** Replaces process.env for KB_BOARD and KB_AGENT. */
  env: Record<string, string | undefined>;
  /** Replaces KanbanClient.local (the unexpected-error test). */
  client?: Layer.Layer<KanbanClient> | undefined;
}
