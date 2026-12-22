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
import type { OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { loadEngine } from "./engine.ts";
import { remarkItems, valueItems } from "./values.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** How many writes are sent as they come, before they are gathered. */
const AT_ONCE = 100;

async function start(outputs: OutputDecl[]) {
  const engine = await loadEngine();
  serve({
    name: "uiua",
    version: engine.version,
    outputs,
    produce: {
      run: ({ document, context, firstLine, emit, stdin, argv }) => {
        const others = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text.replace(/\n?$/, "\n"))
          .join("");
        const lines = document.text.split("\n");
        const hidden =
          others +
          lines
            .splice(0, firstLine)
            .map((line) => `${line}\n`)
            .join("");

        let pending = { stream: 1, text: "" };
        // A program that never ends (the timeout) shows what it printed before, but for the end of
        // a burst: the first writes go at once, a later one only 40 ms after the last that went.
        let writes = 0;
        let flushed = 0;
        const flush = () => {
          if (pending.text === "") return;
          const stream = pending.stream === 2 ? "stderr" : "stdout";
          emit([{ kind: "text/x-ansi", data: { stream, text: pending.text } }]);
          pending = { ...pending, text: "" };
          flushed = performance.now();
        };
        const outcome = (() => {
          try {
            return engine.run(hidden, lines.join("\n"), argv ?? [], stdin ?? "", (stream, text) => {
              if (stream !== pending.stream) flush();
              pending = { stream, text: pending.text + text };
              if (writes++ < AT_ONCE || performance.now() - flushed > 40) flush();
            });
          } finally {
            flush();
          }
        })();
        return {
          status: outcome.ok ? "ok" : "error",
          items: [...valueItems(outcome.values), ...remarkItems(outcome, firstLine)],
        };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then((config) => start(config.outputs)),
);
