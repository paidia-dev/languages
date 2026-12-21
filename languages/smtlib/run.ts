/**
 * The run worker of the SMT-LIB package: solves the script with Z3 (z3.wasm) on Run and shows it
 * in four outputs, which share one solve (solve.ts). The host asks for the outputs one after the
 * other; the first to ask starts the solve, and one that asks a second time starts another.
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
  let last: { uri: string; solve: Solve } | undefined;

  serve({
    name: "z3",
    version: engine.version,
    outputs: config.outputs,
    produce: Object.fromEntries(
      PARTS.map((part) => [
        part,
        ({ document, firstLine, emit, step, signal }) => {
          const { uri, text } = document;
          const shared =
            last?.uri === uri &&
            last.solve.text === text &&
            !last.solve.stopped &&
            !last.solve.taken.has(part);
          if (!last || !shared) {
            last?.solve.stop();
            last = { uri, solve: new Solve(engine, text, firstLine) };
          }
          return last.solve.read(part, { emit, step }, signal);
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
