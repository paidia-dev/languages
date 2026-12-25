/**
 * The run worker of the Uiua package: `run` evaluates the program with Uiua's interpreter in
 * WebAssembly (engine/), streams what it prints (`text/x-ansi`), then shows what it left on the
 * stack, as `uiua run` does: a value as Uiua draws it (`text/plain`), and an array that is a
 * picture as a picture (`image/svg+xml`, engine/src/image.rs). The compiler's remarks come first,
 * on stderr; an error ends the run with Uiua's own report there; each has a diagnostic at its
 * place. `&sc`, `&rs 0` and `&ru 0` read the reader's input text, `&args` their arguments.
 *
 * Nothing interrupts the interpreter from outside, so a program that never ends is the host's
 * timeout, which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import { serve, type Server } from "@paidia/worker";
import { loadEngine } from "./engine.ts";
import { remarkItems, valueItems } from "./values.ts";

async function start(): Promise<Server> {
  const engine = await loadEngine();
  return {
    name: "uiua",
    version: engine.version,
    produce: {
      run: ({ document: { text: all, firstLine, codeStart }, print, stdin, argv }) => {
        const [hidden, code] = [all.slice(0, codeStart), all.slice(codeStart)];
        const outcome = engine.run(hidden, code, argv ?? [], stdin ?? "", (stream, text) => {
          print(stream === 2 ? "stderr" : "stdout", text);
        });
        return {
          status: outcome.ok ? "ok" : "error",
          items: [...valueItems(outcome.values), ...remarkItems(outcome, firstLine)],
        };
      },
    },
  };
}

serve(start());
