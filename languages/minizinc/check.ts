/**
 * MiniZinc reading a model without its data and without solving it, for the marks in the editor:
 * its own parser and type checker (`--model-check-only`), so that an error there is the one a run
 * would report.
 */
import type { Range } from "@paidia/protocol";
import createMiniZinc from "minizinc-glue";
import { giveAddress, type Program, plainly } from "../command-worker.ts";
import { type Message, MODEL, rangeOf } from "./stream.ts";

interface MiniZinc extends Program {
  /** Checks the model; how much memory the module has then. */
  _pg_check(): number;
}

export interface Problem {
  severity: "error" | "warning";
  text: string;
  range: Range;
}

/** Past this much memory, the next check gets a fresh instance: a module never gives memory back. */
const MAX_BYTES = 256 << 20;

export class Checker {
  readonly #module: WebAssembly.Module;
  readonly #library: Record<string, string>;
  #program: Promise<MiniZinc> | undefined;
  #said: Message[] = [];

  constructor(module: WebAssembly.Module, library: Record<string, string>) {
    this.#module = module;
    this.#library = library;
  }

  async #start(): Promise<MiniZinc> {
    giveAddress();
    const program = await createMiniZinc<MiniZinc>({
      instantiateWasm: (
        imports: WebAssembly.Imports,
        done: (instance: WebAssembly.Instance) => void,
      ) => {
        WebAssembly.instantiate(this.#module, imports).then(done);
        return {};
      },
      thisProgram: "minizinc",
      noInitialRun: true,
      print: () => {},
      printErr: () => {},
      onAbort: () => {},
      event: (json: string) => this.#said.push(JSON.parse(json)),
    });
    for (const [path, text] of Object.entries(this.#library)) {
      program.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
      program.FS.writeFile(path, text);
    }
    return program;
  }

  /** MiniZinc's messages about `source`. Two checks never overlap: one has no pause. */
  async check(source: string): Promise<Problem[]> {
    const start = { line: 0, character: 0 };
    try {
      this.#program ??= this.#start();
      const program = await this.#program;
      this.#said = [];
      program.FS.writeFile(`/${MODEL}`, source);
      if (program._pg_check() > MAX_BYTES) this.#program = undefined;
    } catch (error) {
      // What is left of the instance is not used again.
      this.#program = undefined;
      return [
        {
          severity: "error",
          text: `MiniZinc cannot read this model: ${plainly(error)}.`,
          range: { start, end: start },
        },
      ];
    }
    return this.#said.flatMap((message): Problem[] =>
      message.type === "error" || message.type === "warning"
        ? [
            {
              severity: message.type,
              text: message.message ?? "the files include each other in a circle",
              // An error in another file, such as one of the library, is still one of this model.
              range: rangeOf(message, source) ?? { start, end: start },
            },
          ]
        : [],
    );
  }
}
