/**
 * The run worker of the Java package: serves `run` and `bytecode`. javac compiles the document
 * to class files (./compiler.ts); `bytecode` lists them (./bytecode.ts), `run` has TeaVM compile
 * them to WebAssembly and runs that (./program.ts), each run in an instance of its own.
 *
 * The entry point is a `main`, static or not, with or without arguments (JEP 512): the
 * document's own class first, else the only class that has one. What the program prints streams
 * as `text/x-ansi`. A compile error ends with status `error` and javac's diagnostics; an
 * uncaught exception with its stack on stderr and a diagnostic at the document's line, where the
 * browser gives WebAssembly's places (WebKit does not). `System.in`, `Scanner` and
 * `IO.readln` read the reader's input text, or where that is empty ask for each line as they need
 * it (the framework's D97); the arguments are `main`'s. A program that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { listClass } from "./bytecode.ts";
import { type Compiled, type Java, loadCompiler } from "./compiler.ts";
import { type Outcome, runProgram } from "./program.ts";
import { documentDiagnostics, explained, positions, shown, sources, stackLine } from "./sources.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const ORIGIN = { line: 0, character: 0 };
/** How the launcher begins an uncaught exception, as `java` does. */
const UNCAUGHT = 'Exception in thread "main" ';

// As many frames as Java's own default shows of a stack that ran over, not V8's ten.
Error.stackTraceLimit = 100;

const failure = (message: string): Item => ({
  kind: DIAGNOSTICS,
  data: [{ range: { start: ORIGIN, end: ORIGIN }, severity: 1, source: "java", message }],
});

/** javac's diagnostics as an output's items, none when there are none. */
function report({ diagnostics, files }: Compiled): Item[] {
  return diagnostics.length === 0
    ? []
    : [{ kind: DIAGNOSTICS, data: documentDiagnostics(diagnostics, files) }];
}

/** The range of the text on `line` (from 0), without its indentation. */
function lineRange(text: string, line: number) {
  const content = text.split(/\r\n|\n|\r/)[line] ?? "";
  const start = content.length - content.trimStart().length;
  return {
    start: { line, character: start },
    end: { line, character: Math.max(start, content.trimEnd().length) },
  };
}

/** What the end of a run adds to its output. */
function ending(
  outcome: Outcome,
  stderr: string,
  text: string,
  at: (stack: string) => number | undefined,
) {
  if (outcome.ended === "returned" || (outcome.ended === "exit" && outcome.code === 0))
    return { status: "ok" as const, items: [] };
  // The `id` keeps it apart from what the program wrote to stderr.
  const printed = (text: string): Item => ({
    kind: "text/x-ansi",
    id: "end",
    data: { stream: "stderr", text: `${text}\n` },
  });
  if (outcome.ended === "exit")
    return {
      status: "error" as const,
      items: [printed(`The program ended with exit code ${outcome.code}.`)],
    };
  if (outcome.ended === "stopped") {
    const said = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
    // The end of code that TeaVM took for one that no program reaches.
    const why = /unreachable/i.test(said)
      ? "TeaVM made wrong WebAssembly of it. That is this playground's fault, not the program's."
      : said;
    return {
      status: "error" as const,
      items: [printed(`The browser stopped the program: ${why}`)],
    };
  }
  const line = stderr.startsWith(UNCAUGHT) ? at(stderr) : undefined;
  if (line === undefined) return { status: "error" as const, items: [] };
  const [message = ""] = stderr.slice(UNCAUGHT.length).split("\n");
  const diagnostic = { range: lineRange(text, line), severity: 1, source: "java", message };
  return { status: "error" as const, items: [{ kind: DIAGNOSTICS, data: [diagnostic] }] };
}

function start(java: Java, outputs: OutputDecl[]) {
  serve({
    name: "java",
    outputs,
    produce: {
      run: async ({ document, context, firstLine, print, stdin, argv, input, signal }) => {
        const hidden = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const compiled = await java.compile(sources(document.text, hidden), signal);
        const items = report(compiled);
        if (!compiled.ok) return { status: "error", items };

        const path = compiled.files[0]?.path ?? "";
        const own = path.replace(/\.java$/, "");
        const { mains } = compiled;
        const main =
          mains.find((name) => name === own || name.endsWith(`.${own}`)) ??
          (mains.length === 1 ? mains[0] : undefined);
        if (main === undefined)
          return {
            status: "error",
            items: [
              ...items,
              failure(
                mains.length === 0
                  ? "No main method: add `void main() { … }`."
                  : `More than one class has a main method: ${mains.join(", ")}. Keep one, or make one of them public.`,
              ),
            ],
          };

        const { module, problems, refused } = await java.link(compiled, main, signal);
        if (refused !== undefined) return { status: "error", items: [...items, failure(refused)] };
        if (module === undefined) {
          const at = positions(document.text);
          items.push({
            kind: DIAGNOSTICS,
            data: problems.map(({ severity, message, file, line }) => ({
              range:
                file === path && line > 0
                  ? lineRange(document.text, Math.min(line - 1, at(document.text.length).line))
                  : { start: ORIGIN, end: ORIGIN },
              severity: severity === "error" ? 1 : 2,
              source: "teavm",
              // Most often a method that TeaVM's library calls and does not have.
              message:
                file === path || file === null
                  ? explained(message)
                  : `${explained(message)} (${file.slice(file.lastIndexOf("/") + 1)}:${line})`,
            })),
          });
          return { status: "error", items };
        }

        let stderr = "";
        const outcome = await runProgram(
          module,
          {
            stdin: stdin ?? "",
            argv: argv ?? [],
            ask: input,
            place: (file, line) => shown({ file, line }, path, firstLine),
            signal,
          },
          (stream, text) => {
            if (stream === "stderr") {
              // From the exception that left `main` on; before it, enough to see where it begins.
              stderr += text;
              const at = stderr.lastIndexOf(UNCAUGHT);
              stderr = at < 0 ? stderr.slice(-UNCAUGHT.length) : stderr.slice(at, at + 65536);
            }
            // The run is over: the program ends at its next line, as it did when `print` threw.
            if (print(stream, text) === false) throw new Error("The run was stopped");
          },
        );
        const end = ending(outcome, stderr, document.text, (stack) =>
          stackLine(stack, path, firstLine),
        );
        return { status: end.status, items: [...items, ...end.items] };
      },

      bytecode: async ({ document, context, firstLine, signal }) => {
        const hidden = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const compiled = await java.compile(sources(document.text, hidden), signal);
        if (!compiled.ok) return { status: "error", items: report(compiled) };
        const path = compiled.files[0]?.path;
        const source = document.text.split(/\r\n|\n|\r/);
        const texts: string[] = [];
        const mappings: { from: unknown; to: unknown }[] = [];
        let line = 0;
        for (const content of compiled.classes.values()) {
          const listing = listClass(new Uint8Array(content));
          // The reader's classes, not the page's own.
          const own = listing.lines.filter((l) => l.source >= firstLine);
          if (listing.file !== path || (own.length === 0 && listing.lines.length > 0)) continue;
          const lines = listing.text.split("\n");
          for (const mapping of own)
            mappings.push({
              from: {
                start: { line: line + mapping.line, character: 0 },
                end: { line: line + mapping.line, character: (lines[mapping.line] ?? "").length },
              },
              to: {
                start: { line: mapping.source, character: 0 },
                end: { line: mapping.source, character: (source[mapping.source] ?? "").length },
              },
            });
          texts.push(listing.text);
          // The class's own lines, and the empty line between two classes.
          line += lines.length;
        }
        return {
          status: "ok",
          items: [
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "text", text: texts.join("\n"), mappings },
            },
          ],
        };
      },
    },
  });
}

const scope = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
};
scope.playground.starting(
  Promise.all([
    loadCompiler({ links: true }),
    fetch("config.json").then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>),
  ]).then(([java, config]) => start(java, config.outputs)),
);
