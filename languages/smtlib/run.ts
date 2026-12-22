/**
 * The run worker of the SMT-LIB package: solves the script with Z3 (z3.wasm) on Run and shows it
 * in four outputs, which share one solve (solve.ts). The host asks for a document's outputs one
 * after the other; the first to ask starts the solve, and one that asks a second time ends it and
 * starts another. Each document has a solve of its own, which no other document touches.
 */
import type { OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { loadEngine } from "./engine.ts";
import { PARTS, Solve } from "./solve.ts";

interface Config {
  outputs: OutputDecl[];
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start(config: Config) {
  const engine = await loadEngine(await fetch("z3.wasm").then((r) => r.arrayBuffer()));
  /** Each document's last solve, until every part of it was read. */
  const solves = new Map<string, Solve>();

  serve({
    name: "z3",
    version: engine.version,
    outputs: config.outputs,
    produce: Object.fromEntries(
      PARTS.map((part) => [
        part,
        async ({ document, firstLine, emit, step, signal }) => {
          const { uri, text } = document;
          let solve = solves.get(uri);
          const shared =
            solve?.text === text &&
            solve.firstLine === firstLine &&
            !solve.stopped &&
            !solve.taken.has(part);
          if (!solve || !shared) {
            solve?.stop();
            solve = new Solve(engine, text, firstLine);
            solves.set(uri, solve);
          }
          const status = await solve.read(part, { emit, step }, signal);
          if (solve.taken.size === PARTS.length && solves.get(uri) === solve) solves.delete(uri);
          return status;
        },
      ]),
    ),
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
