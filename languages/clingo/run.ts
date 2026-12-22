/**
 * The run worker of the Clingo package: clingo.wasm on the reader's program, on Run. Four outputs
 * show one run of clingo (solve.ts), a fifth the ground program. The reader's input is a second
 * file of the program, such as the facts of an instance, and the arguments are clingo's own
 * options.
 */
import type { OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Runs, type Start } from "../shared-run.ts";
import { type Engine, ground, type Input, PARTS, solve } from "./solve.ts";

interface Config {
  outputs: OutputDecl[];
  version: string;
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start(): Promise<void> {
  const [config, module, script] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    fetch("clingo.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("solver.js").then((r) => r.text()),
  ]);
  const engine: Engine = { module, script };
  const outputs = <P extends string>(
    parts: readonly P[],
    begin: (engine: Engine, input: Input) => Start<P>,
  ) => {
    const runs = new Runs<P>(parts.length);
    return Object.fromEntries(
      parts.map((part) => [
        part,
        async ({
          document,
          firstLine,
          stdin = "",
          argv = [],
          emit,
          step,
          signal,
        }: ProduceContext) => {
          const input = { text: document.text, firstLine, stdin, argv: [...argv] };
          const key = JSON.stringify(input);
          return runs.read(document.uri, key, part, begin(engine, input), { emit, step }, signal);
        },
      ]),
    );
  };
  serve({
    name: "clingo",
    version: config.version,
    outputs: config.outputs,
    produce: { ...outputs(PARTS, solve), ...outputs(["ground"], ground) },
  });
}

world.starting(start());
