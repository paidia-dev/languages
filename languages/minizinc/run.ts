/**
 * The run worker of the MiniZinc package: minizinc.wasm on the reader's model, on Run. Five outputs
 * show one run (solve.ts). The reader's input is the data of the model, and the arguments are
 * MiniZinc's own options, such as `--solver chuffed` or `-a`.
 */
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { Runs } from "../shared-run.ts";
import { type Engine, type Input, PARTS, type Part, solve, withSettings } from "./solve.ts";

interface Config {
  version: string;
}

async function start(): Promise<Server> {
  const [config, library, module, script] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    fetch("library.json").then((r) => r.json() as Promise<Record<string, string>>),
    fetch("minizinc.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("solver.js").then((r) => r.text()),
  ]);
  const engine: Engine = { module, script, library };
  const runs = new Runs<Part, Input>(PARTS, (input) => solve(engine, input));
  return {
    name: "minizinc",
    version: config.version,
    sideBySide: PARTS,
    produce: Object.fromEntries(
      PARTS.map((part) => [
        part,
        ({ document, stdin = "", argv = [], args, emit, print, step, signal }: ProduceContext) => {
          const { uri, text, firstLine } = document;
          const input: Input = { text, firstLine, stdin, argv: withSettings(argv, args) };
          return runs.read(uri, input, part, { emit, print, step }, signal);
        },
      ]),
    ),
  };
}

serve(start());
