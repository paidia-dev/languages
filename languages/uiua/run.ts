/**
 * The run worker of the Uiua package: `run` evaluates the program with Uiua's interpreter in
 * WebAssembly (engine/), streams what it prints (`text/x-ansi`), then shows what it left on the
 * stack, as `uiua run` does: a value as Uiua draws it (`text/plain`), and an array that is a
 * picture as a picture (`image/svg+xml`, engine/src/image.rs). An error ends the run with Uiua's own report on stderr and a diagnostic
 * at its place. `&sc`, `&rs 0` and `&ru 0` read the reader's input text, `&args` their arguments.
 *
 * Nothing interrupts the interpreter from outside, so a program that never ends is the host's
 * timeout, which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { loadEngine } from "./engine.ts";
import { errorItems, valueItems } from "./values.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start(outputs: OutputDecl[]) {
  const engine = await loadEngine();
  serve({
    name: "uiua",
    version: engine.version,
    outputs,
    produce: {
      run: ({ document, context, emit, stdin, argv }) => {
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text.replace(/\n?$/, "\n"))
          .join("");
        const hidden = before.split("\n").length - 1;

        let pending = { stream: 1, text: "" };
        // Output is sent at most every 40 ms, but the first write at once: a
        // program that then never ends (the timeout) still shows it.
        let flushed = Number.NEGATIVE_INFINITY;
        const flush = () => {
          if (pending.text === "") return;
          const stream = pending.stream === 2 ? "stderr" : "stdout";
          emit([{ kind: "text/x-ansi", data: { stream, text: pending.text } }]);
          pending = { ...pending, text: "" };
          flushed = performance.now();
        };
        const outcome = (() => {
          try {
            return engine.run(before + document.text, argv ?? [], stdin ?? "", (stream, text) => {
              if (stream !== pending.stream) flush();
              pending = { stream, text: pending.text + text };
              if (performance.now() - flushed > 40) flush();
            });
          } finally {
            flush();
          }
        })();
        const items = valueItems(outcome.values);
        return outcome.ok
          ? { status: "ok", items }
          : { status: "error", items: [...items, ...errorItems(outcome, hidden)] };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then((config) => start(config.outputs)),
);
