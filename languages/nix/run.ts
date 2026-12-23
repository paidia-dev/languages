/**
 * The run worker of the Nix package: Nix's own evaluator, nix.wasm, on the reader's expression.
 * Three outputs show one evaluation, on Run (evaluate.ts); a fourth shows the expression as Nix
 * parses it, and follows the text. The arguments are those of `nix-instantiate --eval`; the files
 * beside the code are beside it here too.
 */
import type { OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Runs, type Start } from "../shared-run.ts";
import { type Engine, evaluate, type Input, type Library, PARTS, parse } from "./evaluate.ts";

interface Config {
  outputs: OutputDecl[];
  version: string;
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const json = <T>(path: string) => fetch(path).then((r) => r.json() as Promise<T>);

async function start(): Promise<void> {
  const [config, library, module, script] = await Promise.all([
    json<Config>("config.json"),
    json<Library>("library.json"),
    fetch("nix.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("evaluator.js").then((r) => r.text()),
  ]);
  const engine: Engine = { module, script, library };
  const outputs = <P extends string>(
    parts: readonly P[],
    begin: (engine: Engine, input: Input) => Start<P>,
  ) => {
    const runs = new Runs<P, Input>(parts, (input) => begin(engine, input));
    return Object.fromEntries(
      parts.map((part) => [
        part,
        ({
          document,
          firstLine,
          files,
          stdin = "",
          argv = [],
          emit,
          step,
          signal,
        }: ProduceContext) => {
          const input = { text: document.text, firstLine, files, stdin, argv: [...argv] };
          return runs.read(document.uri, input, part, { emit, step }, signal);
        },
      ]),
    );
  };
  serve({
    name: "nix",
    version: config.version,
    features: ["documentContext"],
    outputs: config.outputs,
    produce: { ...outputs(PARTS, evaluate), ...outputs(["parsed"], parse) },
  });
}

world.starting(start());
