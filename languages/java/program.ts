/**
 * Runs a linked program (TeaVM's WebAssembly) once, in an instance of its own: what it prints,
 * its standard input and arguments, and how it ends. A program ends when its `main` has returned
 * and no thread waits: TeaVM's threads take turns on this worker's event loop, so the pending
 * turns are counted here.
 */
import { load } from "teavm-runtime";

export type Stream = "stdout" | "stderr";

export type Outcome =
  | { ended: "returned" }
  | { ended: "exit"; code: number }
  | { ended: "threw"; error: unknown };

export interface ProgramInput {
  stdin: string;
  argv: string[];
}

/** Collects the characters a program prints, one call each, into texts. */
export function printer(print: (stream: Stream, text: string) => void, now = performance.now) {
  const units = new Uint16Array(8192);
  let used = 0;
  let current: Stream = "stdout";
  let text = "";
  let printed = Number.NEGATIVE_INFINITY;
  const collect = () => {
    if (used > 0) text += String.fromCharCode(...units.subarray(0, used));
    used = 0;
  };
  const flush = () => {
    collect();
    if (text === "") return;
    const said = text;
    text = "";
    printed = now.call(performance);
    print(current, said);
  };
  return {
    put(stream: Stream, unit: number) {
      if (stream !== current) {
        flush();
        current = stream;
      }
      units[used++] = unit;
      // At the end of a line, at most every 40 ms, so that a program that never ends still
      // shows what it printed; the first line at once.
      if (unit === 10 && now.call(performance) - printed > 40) flush();
      else if (used === units.length) collect();
    },
    flush,
  };
}

export async function runProgram(
  module: BufferSource,
  { stdin, argv }: ProgramInput,
  print: (stream: Stream, text: string) => void,
): Promise<Outcome> {
  const out = printer(print);
  const input = new TextEncoder().encode(stdin);
  let read = 0;

  let settle: (outcome: Outcome) => void = () => {};
  const outcome = new Promise<Outcome>((resolve) => {
    settle = resolve;
  });
  let over = false;
  const end = (result: Outcome) => {
    if (over) return;
    over = true;
    for (const id of turns) clearTimeout(id);
    settle(result);
  };
  const turns = new Set<ReturnType<typeof setTimeout>>();
  const turn = (run: () => void) => {
    if (over) return;
    try {
      run();
    } catch (error) {
      end({ ended: "threw", error });
    }
    if (turns.size === 0) end({ ended: "returned" });
  };

  const app = await load(module, {
    stackDeobfuscator: { enabled: true, path: "deobfuscator.wasm", infoLocation: "embedded" },
    onExit: (code) => end({ ended: "exit", code }),
    installImports(imports) {
      Object.assign(imports["teavmConsole"] as Record<string, unknown>, {
        putcharStdout: (unit: number) => out.put("stdout", unit),
        putcharStderr: (unit: number) => out.put("stderr", unit),
        // `System.in` (modules/languages/_java/stdin.patch): the next byte, or -1.
        getbyteStdin: () => (read < input.length ? input[read++] : -1),
      });
      imports["teavmAsync"] = {
        offer(instance: unknown, run: (instance: unknown) => void, time: number) {
          const id = setTimeout(
            () => {
              turns.delete(id);
              turn(() => run(instance));
            },
            Math.max(0, time - Date.now()),
          );
          turns.add(id);
          return id;
        },
        kill(id: ReturnType<typeof setTimeout>) {
          clearTimeout(id);
          turns.delete(id);
        },
      };
    },
  });
  turn(() => (app.exports as { main(args: string[]): void }).main(argv));
  const result = await outcome;
  out.flush();
  return result;
}
