// Store environment variables shared by the CLI and MCP adapters (plan §4.4).
import { join } from "node:path";
import { Effect } from "effect";

export const STORE_ENV_KEYS = [
  "KB_HOME",
  "XDG_DATA_HOME",
  "HOME",
  "XDG_CONFIG_HOME",
  "KB_SQLITE_LIB",
] as const;

/** The test entry point passes the run's env; the core reads the store path from process.env. */
export const withStoreEnv = <A, E, R>(
  env: Record<string, string | undefined>,
  run: () => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    const saved = new Map<string, string | undefined>();
    for (const key of STORE_ENV_KEYS) {
      saved.set(key, process.env[key]);
      const value = env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    // Bun caches os.homedir() at startup, so pass a run's HOME through XDG_DATA_HOME.
    if (
      process.env.KB_HOME === undefined &&
      process.env.XDG_DATA_HOME === undefined &&
      process.env.HOME !== undefined &&
      process.env.HOME !== ""
    ) {
      process.env.XDG_DATA_HOME = join(process.env.HOME, ".local", "share");
    }
    return run().pipe(
      Effect.ensuring(
        Effect.sync(() => {
          for (const key of STORE_ENV_KEYS) {
            const value = saved.get(key);
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
          }
        }),
      ),
    );
  });
