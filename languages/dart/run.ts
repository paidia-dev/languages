/**
 * The run worker of the Dart package: `run` compiles the program to WebAssembly with Dart's own
 * compiler (./compiler.ts) and, if it has no error, runs it in a worker of its own (./execute.ts).
 *
 * - What the program prints streams as `text/x-ansi`, standard error apart. It reads the reader's
 *   input text and arguments. It asks for no line: a read of Dart's waits for nothing but the line,
 *   which a worker cannot.
 * - An error of the compiler ends the run with its diagnostics. An error that nothing in the program
 *   caught ends it as `dart run` does, with the error and its trace on standard error, and a mark at
 *   the line.
 * - A program that never ends is stopped with its worker, on Stop or at the host's limit (the
 *   framework's docs/protocol.md §4.4). A compile cannot be stopped: its result is dropped.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type Diagnostic, serve } from "@paidia/worker";
import { type Compile, loadCompiler } from "./compiler.ts";
import { type Ended, type Execute, loadExecute } from "./execute.ts";
import { hint } from "./hints.ts";
import { diagnostics, MAIN } from "./places.ts";
import { type Packages, program, type Support } from "./sources.ts";

declare const __DART_VERSION__: string;

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** Marks the reader's line a trace names first, if it names one. */
function mark({ error, trace }: { error: string; trace: string }, text: string, hidden: number) {
  const row = new RegExp(` \\(${MAIN}:(\\d+)`).exec(trace)?.[1];
  if (row === undefined) return [];
  const line = Number(row) - 1 + hidden;
  const content = text.split("\n")[line] ?? "";
  const found: Diagnostic = {
    range: {
      start: { line, character: content.length - content.trimStart().length },
      end: { line, character: content.trimEnd().length },
    },
    severity: 1,
    source: "dart",
    message: error,
  };
  return [found];
}

/** What is written on standard error of how a program ended. */
function ending(said: Ended): string {
  if ("exit" in said)
    return said.exit === 0 ? "" : `The program ended with exit code ${said.exit}.\n`;
  const note = hint(said.error);
  return `Unhandled exception:\n${said.error}\n${said.trace}${note ? `${note}\n` : ""}`;
}

function start([compile, execute, outputs, site, support]: [
  Compile,
  Execute,
  OutputDecl[],
  Packages,
  Support,
]) {
  serve({
    name: "dart",
    version: __DART_VERSION__,
    outputs,
    produce: {
      run: async ({ document, context, firstLine, print, stdin, argv, signal }) => {
        // A host that does not put the hidden lines into the document sends them apart.
        const before = context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .map((c) => `${c.text}\n`)
          .join("");
        const text = before + document.text;
        const added = before.split("\n").length - 1;
        const hidden = added + firstLine;
        const listed = (found: Diagnostic[]): Item[] =>
          found.length === 0
            ? []
            : [
                {
                  kind: DIAGNOSTICS,
                  data: found.map((d) => ({
                    ...d,
                    range: {
                      start: { ...d.range.start, line: Math.max(0, d.range.start.line - added) },
                      end: { ...d.range.end, line: Math.max(0, d.range.end.line - added) },
                    },
                  })),
                },
              ];

        const { wasm, js, map, messages, failure } = await compile(program(text, site, support));
        // Stopped meanwhile: the program is not to start.
        if (signal.aborted) return "error";
        const marks = diagnostics(
          messages,
          text,
          hidden,
          site.packages.map(({ name }) => name),
        );
        if (!wasm || !js || !map) {
          if (!marks.some((d) => d.severity === 1))
            marks.push({
              range: {
                start: { line: hidden, character: 0 },
                end: { line: hidden, character: 0 },
              },
              severity: 1,
              source: "dart",
              message: `Dart's compiler failed: ${failure ?? "it gave no program"}`,
            });
          return { status: "error", items: listed(marks) };
        }

        const said = await execute(
          { wasm, js, map, hidden, argv: argv ?? [], input: stdin ?? "" },
          print,
          signal,
        );
        const end = ending(said);
        const failed = !("exit" in said) || said.exit !== 0;
        return {
          status: failed ? "error" : "ok",
          items: [
            // The `id` keeps it apart from a line that the program left open.
            ...(end === ""
              ? []
              : [{ kind: "text/x-ansi", id: "end", data: { stream: "stderr", text: end } }]),
            ...listed("error" in said ? [...marks, ...mark(said, text, hidden)] : marks),
          ],
        };
      },
    },
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const json = async <T>(path: string): Promise<T> => (await fetch(path)).json() as Promise<T>;
world.starting(
  Promise.all([
    loadCompiler(),
    loadExecute(),
    json<{ outputs: OutputDecl[] }>("config.json").then(({ outputs }) => outputs),
    json<Packages>("packages.json"),
    json<Support>("support.json"),
  ]).then(start),
);
