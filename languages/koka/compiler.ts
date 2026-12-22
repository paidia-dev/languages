/**
 * The compiler worker of the Koka package: serves the `run` output. It
 * compiles the document with Koka's compiler (koka.wasm, GHC's WebAssembly
 * backend) to JavaScript and runs that (./engine.ts). A classic worker (a
 * module worker made from a blob: URL does not start in Chromium inside the
 * frame's opaque origin): it loads the compiler and the precompiled standard
 * library (stdlib.json) in the background, and the messages that arrive
 * meanwhile wait for its listener (the framework's docs/protocol.md §3.1).
 *
 * Each run starts a fresh compiler instance and evaluates the program's
 * modules afresh, so runs affect each other not at all and one worker serves
 * every document. A compile cannot be interrupted; the host's timeout
 * restarts the worker (the framework's docs/protocol.md §4.4).
 */
import type { Diagnostic, Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { inTurn } from "../in-turn.ts";
import { type Bundle, compile, filesOf, MAIN_FILE, run } from "./engine.ts";
import { type Message, toMessage, withoutModule } from "./messages.ts";

/** One program at a time: they print through the worker's one `console` (./engine.ts). */
const turn = inTurn();

const OUTPUTS: OutputDecl[] = [
  {
    id: "run",
    title: "Output",
    triggers: ["run"],
    kinds: ["text/x-ansi", "application/vnd.playground.diagnostics+json"],
    timeoutMs: 20_000,
  },
  {
    id: "compile",
    title: "Compiler",
    triggers: ["demand"],
    kinds: ["text/plain", "application/vnd.playground.diagnostics+json"],
    timeoutMs: 20_000,
  },
];

async function loadModule(path: string): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(path));
  } catch {
    // Served with another type than application/wasm: compile the bytes.
    return WebAssembly.compile(await (await fetch(path)).arrayBuffer());
  }
}

/** The end of the token (a string or a word) at a position, so that a diagnostic marks something visible. */
function wordEnd(text: string, line: number, character: number): number {
  const source = text.split("\n")[line] ?? "";
  const rest = /^"(?:[^"\\]|\\.)*"?|^[\w'/-]+|^./.exec(source.slice(character));
  return character + (rest?.[0].length ?? 0);
}

/** The UTF-16 offset in `line` of the compiler's column, which counts code points (from 0). */
function utf16(line: string, column: number): number {
  let at = 0;
  let n = 0;
  for (const c of line) {
    if (n >= column) return at;
    at += c.length;
    n++;
  }
  return at + Math.max(0, column - n);
}

/** A compiler message as an LSP diagnostic, in the document (`skip` lines of context precede it). */
function toDiagnostic(m: Message, text: string, skip: number): Diagnostic {
  const severity = m.severity === "error" ? 1 : 2;
  if (m.line === 0)
    return {
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      severity,
      source: "koka",
      message: m.message,
    };
  const lines = text.split("\n");
  const line = Math.max(0, m.line - 1 - skip);
  const character = utf16(lines[line] ?? "", Math.max(0, m.column - 1));
  const endLine = m.endLine === undefined ? line : Math.max(0, m.endLine - 1 - skip);
  const endCharacter =
    m.endColumn === undefined
      ? wordEnd(text, line, character)
      : utf16(lines[endLine] ?? "", Math.max(0, m.endColumn - 1));
  return {
    range: { start: { line, character }, end: { line: endLine, character: endCharacter } },
    severity,
    source: "koka",
    message: m.message,
  };
}

/** Hidden and visible context files come first, as one source: the document's own lines are `skip` lines further down. */
function withContext(context: { role: string; text: string }[]): {
  prefix: string;
  skip: number;
} {
  const before = context.filter((c) => c.role === "prelude" || c.role === "setup");
  const prefix = before.map((c) => `${c.text}\n`).join("");
  return { prefix, skip: prefix === "" ? 0 : prefix.split("\n").length - 1 };
}

function start(module: WebAssembly.Module, bundle: Bundle) {
  const files = filesOf(bundle);
  serve({
    name: "koka",
    version: bundle.version,
    outputs: OUTPUTS,
    produce: {
      // The compiler's own words, as `koka` prints them compiling a file: its
      // messages in order, a blank line after each. Nothing runs.
      compile: async ({ document, context }) => {
        const { prefix, skip } = withContext(context);
        const compiled = compile(module, files, "main", withoutModule(prefix + document.text));
        const diagnostics = compiled.errors
          .map((e) => toMessage(e, MAIN_FILE))
          .filter((m) => m.line > 0)
          .map((m) => toDiagnostic(m, document.text, skip));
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
      run: async ({ document, context, emit, signal }) => {
        const { prefix, skip } = withContext(context);

        let pending = "";
        let flushed = performance.now();
        const flush = () => {
          if (pending === "") return;
          const item: Item = { kind: "text/x-ansi", data: { stream: "stdout", text: pending } };
          pending = "";
          flushed = performance.now();
          emit([item]);
        };
        const print = (text: string) => {
          pending += text;
          if (performance.now() - flushed > 40) flush();
        };
        const outcome = await turn(signal, () => run(module, files, prefix + document.text, print));
        flush();

        const diagnostics = outcome.messages.map((m) => toDiagnostic(m, document.text, skip));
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
  loadModule("koka.wasm"),
  fetch("stdlib.json").then((r) => r.json() as Promise<Bundle>),
]).then(([module, bundle]) => start(module, bundle));
