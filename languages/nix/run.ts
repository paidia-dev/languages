/**
 * The run worker of the Nix package: Nix's own evaluator, nix.wasm, on the reader's expression.
 * Three outputs show one evaluation, on Run (evaluate.ts); a fourth shows the expression as Nix
 * parses it, and follows the text. A fifth, `check`, runs a page's tests (check.ts). The arguments are
 * those of `nix-instantiate --eval`; the files beside the code are beside it here too.
 */
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { Runs, type Start } from "../shared-run.ts";
import { check } from "./check.ts";
import { type Engine, evaluate, type Input, type Library, PARTS, parse } from "./evaluate.ts";

interface Config {
  version: string;
}

const json = <T>(path: string) => fetch(path).then((r) => r.json() as Promise<T>);

async function start(): Promise<Server> {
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
        ({ document, stdin = "", argv = [], emit, print, step, signal }: ProduceContext) => {
          const { uri, text, firstLine, files } = document;
          const input = { text, firstLine, files, stdin, argv: [...argv] };
          return runs.read(uri, input, part, { emit, print, step }, signal);
        },
      ]),
    );
  };
  return {
    name: "nix",
    version: config.version,
    sideBySide: [...PARTS, "parsed", "check"],
    produce: {
      ...outputs(PARTS, evaluate),
      ...outputs(["parsed"], parse),
      check: (asked) => check(engine, asked),
    },
  };
}

serve(start());
