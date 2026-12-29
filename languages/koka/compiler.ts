/**
 * The compiler worker of the Koka package: serves the `run` output. It
 * compiles the document with Koka's compiler (koka.wasm, GHC's WebAssembly
 * backend) to JavaScript and runs that (./engine.ts). A classic worker (a
 * module worker made from a blob: URL does not start in Chromium inside the
 * frame's opaque origin): it loads the compiler and the precompiled standard
 * library (stdlib.json) in the background, and the messages that arrive
 * meanwhile wait for its listener (the framework's docs/protocol.md §3.1).
 *
 * The compiler stays for the next run, with the library's modules it has
 * loaded, and so do those of them that ran, each set back to its first state,
 * while the program's and the site's own modules are evaluated anew; a run
 * finds nothing of the one before, and one worker serves every document.
 * The start compiles a program of its own, so that the reader's first run
 * finds the compiler warm. A run lasts until no timer of the program is left
 * (../timers.ts). A compile cannot be interrupted; the host's timeout
 * restarts the worker (the framework's docs/protocol.md §4.4).
 */
import type { Diagnostic, Item } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { withoutInput } from "../ended.ts";
import { type Bundle, Compiler, filesOf, MAIN_FILE, Modules, run } from "./engine.ts";
import { type Message, toMessage, withoutModule } from "./messages.ts";

/** The end of the token (a string or a word) at a position, so that a diagnostic marks something visible. */
function wordEnd(text: string, line: number, character: number): number {
  const source = text.split("\n")[line] ?? "";
  const rest = /^"(?:[^"\\]|\\.)*"?|^[\w'/-]+|^./.exec(source.slice(character));
  return character + (rest?.[0].length ?? 0);
}

/** A compiler message as an LSP diagnostic, in the document. */
function toDiagnostic(m: Message, text: string): Diagnostic {
  const severity = m.severity === "error" ? 1 : 2;
  if (m.line === 0)
    return {
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      severity,
      source: "koka",
      message: m.message,
    };
  const lines = text.split("\n");
  const line = Math.max(0, m.line - 1);
  // A line with no column: all of it that is written.
  if (m.column === 0) {
    const written = lines[line] ?? "";
    return {
      range: {
        start: { line, character: written.length - written.trimStart().length },
        end: { line, character: written.trimEnd().length },
      },
      severity,
      source: "koka",
      message: m.message,
    };
  }
  const character = Math.max(0, m.column - 1);
  const endLine = m.endLine === undefined ? line : Math.max(0, m.endLine - 1);
  const endCharacter =
    m.endColumn === undefined ? wordEnd(text, line, character) : Math.max(0, m.endColumn - 1);
  return {
    range: { start: { line, character }, end: { line: endLine, character: endCharacter } },
    severity,
    source: "koka",
    message: m.message,
  };
}

function start(module: WebAssembly.Module, bundle: Bundle) {
  const files = filesOf(bundle);
  const compiler = new Compiler(module, files);
  const modules = new Modules(files);
  compiler.compile("main", "fun main()\n  ()\n");
  serve({
    name: "koka",
    version: bundle.version,
    produce: {
      // The compiler's own words, as `koka` prints them compiling a file: its
      // messages in order, a blank line after each. Nothing runs.
      compile: async ({ document }) => {
        const compiled = compiler.compile("main", withoutModule(document.text));
        const diagnostics = compiled.errors
          .map((e) => toMessage(e, MAIN_FILE))
          .filter((m) => m.line > 0)
          .map((m) => toDiagnostic(m, document.text));
        const text = compiled.errors.map((e) => `${e}\n`).join("\n");
        const items: Item[] = [
          {
            kind: "text/plain",
            data: text === "" ? "The compiler had nothing to say.\n" : text,
          },
        ];
        if (diagnostics.length > 0)
          items.push({ kind: "application/vnd.playground.diagnostics+json", data: diagnostics });
        return { status: compiled.success ? "ok" : "error", items };
      },
      run: async ({ document, stdin, print, emit, signal }) => {
        const lines = (stdin ?? "").split("\n");
        // What stands after the last line end is no line if it is empty.
        if (lines.at(-1) === "") lines.pop();
        const atEnd = withoutInput({ stdin, emit });
        const readline = () => {
          if (lines.length === 0) atEnd();
          return lines.shift() ?? null;
        };
        const outcome = await run(compiler, modules, document.text, print, readline, signal);
        const diagnostics = outcome.messages.map((m) => toDiagnostic(m, document.text));
        const items: Item[] =
          diagnostics.length === 0
            ? []
            : [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }];
        return { status: outcome.ok ? "ok" : "error", items };
      },
    },
  });
}

Promise.all([
  WebAssembly.compileStreaming(fetch("koka.wasm")),
  fetch("stdlib.json").then((r) => r.json() as Promise<Bundle>),
]).then(([module, bundle]) => start(module, bundle));
