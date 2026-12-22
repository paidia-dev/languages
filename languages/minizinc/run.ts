/**
 * The run worker of the MiniZinc package: minizinc.wasm on the reader's model, on Run. Five outputs
 * show one run (solve.ts). The reader's input is the data of the model, and the arguments are
 * MiniZinc's own options, such as `--solver chuffed` or `-a`.
 */
import type { OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Runs } from "../shared-run.ts";
import { type Engine, type Input, PARTS, type Part, solve } from "./solve.ts";

interface Config {
  outputs: OutputDecl[];
  version: string;
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start(): Promise<void> {
  const [config, library, module, script] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    fetch("library.json").then((r) => r.json() as Promise<Record<string, string>>),
    fetch("minizinc.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("solver.js").then((r) => r.text()),
  ]);
  const engine: Engine = { module, script, library };
  const runs = new Runs<Part>(PARTS.length);
  serve({
    name: "minizinc",
    version: config.version,
    outputs: config.outputs,
    produce: Object.fromEntries(
      PARTS.map((part) => [
        part,
        ({ document, firstLine, stdin = "", argv = [], emit, step, signal }: ProduceContext) => {
          const input: Input = { text: document.text, firstLine, stdin, argv: [...argv] };
          const key = JSON.stringify(input);
          return runs.read(document.uri, key, part, solve(engine, input), { emit, step }, signal);
        },
      ]),
    ),
  });
}

world.starting(start());
