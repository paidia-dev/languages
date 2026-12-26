/**
 * The run worker of the Dart package: `run` compiles the program to WebAssembly with Dart's own
 * compiler (./compiler.ts) and, if it has no error, runs it in a worker of its own (./execute.ts).
 *
 * - What the program prints streams as `text/x-ansi`, standard error apart. It reads the reader's
 *   input text and arguments. It asks for no line: a read of Dart's waits for nothing but the line,
 *   which a worker cannot. So a read without an input text is told once.
 * - An error of the compiler ends the run with its diagnostics. An error that nothing in the program
 *   caught ends it as `dart run` does, with the error and its trace on standard error, and a mark at
 *   the line.
 * - A program that never ends is stopped with its worker, on Stop or at the host's limit (the
 *   framework's docs/protocol.md §4.4). A compile cannot be stopped: its result is dropped.
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, serve, type Server } from "@paidia/worker";
import { endedWith, withoutInput } from "../ended.ts";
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
  if ("exit" in said) return said.exit === 0 ? "" : `${endedWith(said.exit)}\n`;
  const note = hint(said.error);
  return `Unhandled exception:\n${said.error}\n${said.trace}${note ? `${note}\n` : ""}`;
}

function start([compile, execute, site, support]: [Compile, Execute, Packages, Support]): Server {
  return {
    name: "dart",
    version: __DART_VERSION__,
    sideBySide: ["run"],
    produce: {
      run: async (context) => {
        const { document, print, stdin, argv, signal } = context;
        const { text, firstLine } = document;
        const listed = (data: Diagnostic[]): Item[] =>
          data.length === 0 ? [] : [{ kind: DIAGNOSTICS, data }];

        const { wasm, js, map, messages, failure } = await compile(program(text, site, support));
        // Stopped meanwhile: the program is not to start.
        if (signal.aborted) return "error";
        const marks = diagnostics(
          messages,
          text,
          firstLine,
          site.packages.map(({ name }) => name),
        );
        if (!wasm || !js || !map) {
          if (!marks.some((d) => d.severity === 1))
            marks.push({
              range: {
                start: { line: firstLine, character: 0 },
                end: { line: firstLine, character: 0 },
              },
              severity: 1,
              source: "dart",
              message: `Dart's compiler failed: ${failure ?? "it gave no program"}`,
            });
          return { status: "error", items: listed(marks) };
        }

        const said = await execute(
          { wasm, js, map, hidden: firstLine, argv: argv ?? [], input: stdin ?? "" },
          print,
          signal,
          withoutInput(context),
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
            ...listed("error" in said ? [...marks, ...mark(said, text, firstLine)] : marks),
          ],
        };
      },
    },
  };
}

const json = async <T>(path: string): Promise<T> => (await fetch(path)).json() as Promise<T>;
serve(
  Promise.all([
    loadCompiler(),
    loadExecute(),
    json<Packages>("packages.json"),
    json<Support>("support.json"),
  ]).then(start),
);
