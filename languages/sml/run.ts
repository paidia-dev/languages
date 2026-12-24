/**
 * The run worker of the Standard ML package: serves the `run` output (the
 * program evaluated declaration by declaration, as a toplevel reads a file)
 * and `types` (what each declaration binds, with its type). SOSML
 * (sosml.js, loaded as a script) interprets in plain JavaScript, so the
 * package needs policy `wasm`, not `eval`.
 *
 * `run` streams one `text/x-ansi` item per declaration: what the program
 * printed, then what the declaration bound as the toplevel prints it
 * (`val x = 1 : int`); its `source` is the declaration. A syntax or type
 * error ends the run with status `error` and a diagnostics item, an uncaught
 * exception with `uncaught exception Name` on stderr; the declarations before
 * the failure keep their output. What the page's hidden lines print or bind
 * is not shown. Each run starts from the Basis library, so
 * runs do not affect each other. A program that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4).
 *
 * `types` checks without evaluating: one `code` item per declaration with
 * its bindings and types, linked to the declaration.
 */
import type { Item, Range } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { analyse, type Span } from "./analyse.ts";
import { diagnosticsOf } from "./diagnostics.ts";
import { lineStarts, positionAt } from "./positions.ts";
import type { Interpreter } from "./sosml.ts";

importScripts("sosml.js");
const I = (globalThis as unknown as { Interpreter: Interpreter }).Interpreter;

function start(): Server {
  return {
    name: "sosml",
    version: I.Version.VERSION,
    produce: {
      run: ({ document: { text, codeStart }, emit }) => {
        const starts = lineStarts(text);
        const range = (span: Span): Range => ({
          start: positionAt(starts, span.start),
          end: positionAt(starts, span.end),
        });
        const analysis = analyse(I, text, {
          evaluate: true,
          onStep: (step) => {
            if (step.end <= codeStart) return;
            const out = step.stdout + step.bindings.map((b) => `${b}\n`).join("");
            if (out === "") return;
            const data = { stream: "stdout", text: out };
            emit([{ kind: "text/x-ansi", data, source: range(step) }]);
          },
        });
        const { failure } = analysis;
        if (!failure) return "ok";
        if (failure.kind === "exception")
          return {
            status: "error",
            items: [
              { kind: "text/x-ansi", data: { stream: "stderr", text: `${failure.message}\n` } },
            ],
          };
        return {
          status: "error",
          items: [
            {
              kind: "application/vnd.playground.diagnostics+json",
              data: diagnosticsOf(analysis, text).filter((d) => d.severity === 1),
            },
          ],
        };
      },
      types: ({ document }) => {
        const analysis = analyse(I, document.text, { evaluate: false });
        const starts = lineStarts(document.text);
        const items: Item[] = analysis.steps.flatMap((step): Item[] =>
          step.bindings.length === 0
            ? []
            : [
                {
                  kind: "application/vnd.playground.code+json",
                  data: { language: "sml", text: step.bindings.join("\n") },
                  source: {
                    start: positionAt(starts, step.start),
                    end: positionAt(starts, step.end),
                  },
                },
              ],
        );
        if (!analysis.failure) return { status: "ok", items };
        return {
          status: "error",
          items: [
            ...items,
            {
              kind: "application/vnd.playground.diagnostics+json",
              data: diagnosticsOf(analysis, document.text).filter((d) => d.severity === 1),
            },
          ],
        };
      },
    },
  };
}

serve(start());
