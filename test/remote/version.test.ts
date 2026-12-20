import { describe, expect, test } from "bun:test";
import { connect } from "node:net";
import { Effect } from "effect";

// biome-ignore-all lint/suspicious/noExplicitAny: planned APIs are loaded at run time
// The core, client and adapters (RFC-0003/0004) are not built yet. Their modules and the
// shared helpers (plan section 1.2) load at run time so this file type-checks today.
const load = (p: string): Promise<any> => import(p);

const sup = () => load("../support/index.ts");

const freePort = (): Promise<number> => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(""),
  });
  const port = server.port as number;
  server.stop(true);
  return Promise.resolve(port);
};

const canConnect = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    let settled = false;
    const done = (open: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(500, () => done(false));
  });

describe("kb serve version check", () => {
  test.each([
    [0, "schema_outdated", 30],
    [2, "schema_too_new", 31],
  ])(
    "TC-VER-012 kb serve refuses to start on a schema mismatch (user_version %i)",
    async (v, code, exit) => {
      const { withCore, seedF2, rawSql, dbSnapshot, expectError } = await sup();
      await withCore(
        Effect.gen(function* () {
          yield* seedF2();
          yield* rawSql(`PRAGMA user_version = ${v}`);
          const before = yield* dbSnapshot();
          const port = yield* Effect.promise(() => freePort());
          const attempt = yield* Effect.promise(async () => {
            try {
              const serve = (await load(
                "../../src/adapters/serve/index.ts",
              )) as any;
              if (typeof serve.start !== "function")
                throw new Error("`kb serve` is not built yet");
              const handle = await serve.start({
                port,
                headers: {},
              });
              return { ok: true as const, handle };
            } catch (error) {
              return { ok: false as const, error };
            }
          });
          if (attempt.ok) {
            yield* Effect.promise(() => attempt.handle.close());
            throw new Error(`kb serve started with schema version ${v}`);
          }
          const err = attempt.error as any;
          if (
            !err ||
            typeof err._tag !== "string" ||
            typeof err.code !== "string"
          )
            throw err;
          const checked = yield* expectError(Effect.fail(err), code, exit);
          expect(checked.stored).toBe(v);
          expect(checked.expected).toBe(1);
          expect(String(checked.message)).toContain(String(v));
          expect(String(checked.message)).toContain("1");
          expect(yield* dbSnapshot()).toEqual(before);
          // Refused before binding: nothing is listening on the port.
          expect(yield* Effect.promise(() => canConnect(port))).toBe(false);
        }),
      );
    },
  );
});
