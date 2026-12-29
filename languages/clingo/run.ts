/**
 * The run worker of the Clingo package: clingo.wasm on the reader's program, on Run. Four outputs
 * show one run of clingo (solve.ts), a fifth the ground program. The reader's input is a second
 * file of the program, such as the facts of an instance, and the arguments are clingo's own
 * options.
 */
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { Runs, type Start } from "../shared-run.ts";
import { type Engine, ground, type Input, PARTS, solve, withSettings } from "./solve.ts";

interface Config {
  version: string;
}

async function start(): Promise<Server> {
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
    const runs = new Runs<P, Input>(parts, (input) => begin(engine, input));
    return Object.fromEntries(
      parts.map((part) => [
        part,
        async ({
          document,
          stdin = "",
          argv = [],
          args,
          emit,
          print,
          step,
          signal,
        }: ProduceContext) => {
          const { uri, text, firstLine } = document;
          const input = { text, firstLine, stdin, argv: withSettings(argv, args) };
          return runs.read(uri, input, part, { emit, print, step }, signal);
        },
      ]),
    );
  };
  return {
    name: "clingo",
    version: config.version,
    sideBySide: [...PARTS, "ground"],
    produce: { ...outputs(PARTS, solve), ...outputs(["ground"], ground) },
  };
}

serve(start());
