/**
 * The run worker of the Standard ML package: serves the `run` output (the
 * program evaluated declaration by declaration, as a toplevel reads a file)
 * and `types` (what each declaration binds, with its type). SOSML
 * (sosml.js, loaded as a script) interprets in plain JavaScript, so the
 * package needs policy `wasm`, not `eval`.
 *
 * `run` streams one `text/x-ansi` item per declaration, more if the program
 * wrote to `stdErr`: what the program printed, then what the declaration bound
 * as the toplevel prints it
 * (`val x = 1 : int`); its `source` is the declaration. A syntax or type
 * error ends the run with status `error` and a diagnostics item, an uncaught
 * exception with `uncaught exception Name` on stderr; the declarations before
 * the failure keep their output. What the page's hidden lines print or bind
 * is not shown. Each run starts from the Basis library and its own standard input, so
 * runs do not affect each other. A program that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4).
 *
 * `types` checks without evaluating: one `code` item per declaration with
 * its bindings and types, linked to the declaration.
 */
import { type Item, type Range, positionAt } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { withoutInput } from "../ended.ts";
import { analyse, type Span } from "./analyse.ts";
import { giveInput } from "./basis.ts";
import { diagnosticsOf } from "./diagnostics.ts";
import type { Interpreter } from "./sosml.ts";

importScripts("sosml.js");
const I = (globalThis as unknown as { Interpreter: Interpreter }).Interpreter;

function start(): Server {
  return {
    name: "sosml",
    version: I.Version.VERSION,
    produce: {
      run: ({ document: { text, codeStart }, stdin, emit }) => {
        const range = (span: Span): Range => ({
          start: positionAt(text, span.start),
          end: positionAt(text, span.end),
        });
        giveInput(stdin ?? "", withoutInput({ stdin, emit }));
        const analysis = analyse(I, text, {
          evaluate: true,
          onStep: (step) => {
            if (step.end <= codeStart) return;
            const shown = [...step.printed];
            const bound = step.bindings.map((b) => `${b}\n`).join("");
            const before = shown.at(-1)?.stream === "stdout" ? shown.pop()?.text : "";
            if (before + bound) shown.push({ stream: "stdout", text: before + bound });
            if (shown.length === 0) return;
            const source = range(step);
            emit(shown.map((data) => ({ kind: "text/x-ansi", data, source })));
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
        const items: Item[] = analysis.steps.flatMap((step): Item[] =>
          step.bindings.length === 0
            ? []
            : [
                {
                  kind: "application/vnd.playground.code+json",
                  data: { language: "sml", text: step.bindings.join("\n") },
                  source: {
                    start: positionAt(document.text, step.start),
                    end: positionAt(document.text, step.end),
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
