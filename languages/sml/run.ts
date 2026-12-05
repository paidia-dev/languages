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
 * the failure keep their output. Each run starts from the Basis library, so
 * runs do not affect each other. A program that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4).
 *
 * `types` checks without evaluating: one `code` item per declaration with
 * its bindings and types, linked to the declaration.
 */
import type { Item, OutputDecl, Range } from "@code-playgrounds/protocol";
import { serve } from "@code-playgrounds/worker";
import { analyse, type Span } from "./analyse.ts";
import { diagnosticsOf } from "./diagnostics.ts";
import { lineStarts, positionAt } from "./positions.ts";
import type { Interpreter } from "./sosml.ts";

importScripts("sosml.js");
const I = (globalThis as unknown as { Interpreter: Interpreter }).Interpreter;

interface Config {
  outputs: OutputDecl[];
}

/** The files before the document, as one text, and the offsets of the hidden `setup` files in it. */
function contextBefore(context: { role: string; text: string }[]) {
  let prefix = "";
  const hidden: [number, number][] = [];
  for (const file of context) {
    if (file.role !== "prelude" && file.role !== "setup") continue;
    if (file.role === "setup") hidden.push([prefix.length, prefix.length + file.text.length + 1]);
    prefix += `${file.text}\n`;
  }
  return { prefix, hidden };
}

function start(config: Config) {
  serve({
    name: "sosml",
    version: I.Version.VERSION,
    outputs: config.outputs,
    produce: {
      run: ({ document, context, emit }) => {
        const { prefix, hidden } = contextBefore(context);
        const text = prefix + document.text;
        const starts = lineStarts(text);
        const skip = prefix.length;
        const range = (span: Span): Range => ({
          start: positionAt(starts, span.start - skip),
          end: positionAt(starts, span.end - skip),
        });
        const analysis = analyse(I, text, {
          evaluate: true,
          onStep: (step) => {
            // What a hidden setup file prints or binds is not the reader's.
            if (hidden.some(([from, to]) => from <= step.start && step.end <= to)) return;
            const out = step.stdout + step.bindings.map((b) => `${b}\n`).join("");
            if (out === "") return;
            emit([
              {
                kind: "text/x-ansi",
                data: { stream: "stdout", text: out },
                ...(step.start >= skip ? { source: range(step) } : {}),
              },
            ]);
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
              data: diagnosticsOf(analysis, text, skip).filter((d) => d.severity === 1),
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
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
