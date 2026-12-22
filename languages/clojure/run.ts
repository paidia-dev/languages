/**
 * The run worker of the Clojure package: `run` evaluates the program's forms one by one with SCI
 * (engine/src/page/engine.cljs), as Clojure loads a file, streams what they print (`text/x-ansi`),
 * then shows the last form's value as the REPL prints it (`text/plain`). An error ends the run
 * with its message, its place and the calls it came through on stderr, and a diagnostic.
 * `*in*` holds the reader's input text, `*command-line-args*` their arguments.
 *
 * Nothing interrupts SCI from outside, so a program that never ends is the host's timeout, which
 * restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { FILE, loadEngine } from "./engine.ts";
import { diagnostic, report } from "./places.ts";

declare const __SCI_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start(outputs: OutputDecl[]) {
  const engine = loadEngine();
  serve({
    name: "clojure",
    version: __SCI_VERSION__,
    outputs,
    produce: {
      run: ({ document, context, emit, stdin, argv }) => {
        const setup = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => c.text)
          .join("\n");

        let pending: { stream: 1 | 2; text: string } = { stream: 1, text: "" };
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
        const { value, error } = engine.run(
          setup,
          document.text,
          argv ?? [],
          stdin ?? "",
          (stream, text) => {
            if (stream !== pending.stream) flush();
            pending = { stream, text: pending.text + text };
            if (performance.now() - flushed > 40) flush();
          },
        );
        flush();
        if (error === undefined)
          return {
            status: "ok",
            items: typeof value === "string" ? [{ kind: "text/plain", data: `${value}\n` }] : [],
          };
        return {
          status: "error",
          items: [
            { kind: "text/x-ansi", data: { stream: "stderr", text: report(error, document.text) } },
            // An error of the hidden setup has no place in the document.
            ...(error.line && error.file === FILE
              ? [
                  {
                    kind: "application/vnd.playground.diagnostics+json" as const,
                    data: [diagnostic(error, document.text)],
                  },
                ]
              : []),
          ],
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
