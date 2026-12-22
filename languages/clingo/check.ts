/**
 * clingo reading a program without grounding or solving it, for the marks in the editor: its own
 * parser and checks, so that an error there is the one a run would report.
 */
import createClingo from "clingo-glue";
import { giveAddress, plainly, type Program } from "../command-worker.ts";
import { type Message, PROGRAM, readMessages } from "./messages.ts";

interface Clingo extends Program {
  _pg_check(): void;
}

export class Checker {
  readonly #module: WebAssembly.Module;
  #program: Promise<Clingo> | undefined;
  #said: string[] = [];

  constructor(module: WebAssembly.Module) {
    this.#module = module;
  }

  #start(): Promise<Clingo> {
    giveAddress();
    return createClingo<Clingo>({
      instantiateWasm: (
        imports: WebAssembly.Imports,
        done: (instance: WebAssembly.Instance) => void,
      ) => {
        WebAssembly.instantiate(this.#module, imports).then(done);
        return {};
      },
      noInitialRun: true,
      print: () => {},
      printErr: () => {},
      onAbort: () => {},
      event: (json: string) => {
        const report = JSON.parse(json) as { type: string; text: string };
        if (report.type === "message") this.#said.push(report.text);
      },
      full: () => false,
      tick: () => {},
    });
  }

  /** clingo's messages about `source`. Two calls never overlap: the check itself has no pause. */
  async check(source: string): Promise<Message[]> {
    try {
      this.#program ??= this.#start();
      const program = await this.#program;
      this.#said = [];
      program.FS.writeFile(`/${PROGRAM}`, source);
      program._pg_check();
    } catch (error) {
      // What is left of the instance is not used again.
      this.#program = undefined;
      const start = { line: 0, character: 0 };
      return [
        {
          severity: "error",
          text: `clingo cannot read this program: ${plainly(error)}.`,
          range: { start, end: start },
        },
      ];
    }
    return readMessages(this.#said.join("\n"), source);
  }
}
