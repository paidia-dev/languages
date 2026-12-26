/**
 * The run worker of the Java package: serves `run`, `check` and `bytecode`. javac compiles the
 * document to class files (./compiler.ts); `bytecode` lists them (./bytecode.ts), `run` has TeaVM
 * compile them to WebAssembly and runs that (./program.ts), each run in an instance of its own.
 * `check` does so with the page's tests (./check.ts), all in one instance; those after a test that
 * ended the program run in another.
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
import type { Item } from "@paidia/protocol";
import { type Diagnostic, serve, type Server, type TextDocument } from "@paidia/worker";
import { Checks, Report, secret } from "../checks.ts";
import { endedWith } from "../ended.ts";
import { listClass } from "./bytecode.ts";
import {
  composed,
  mistakes,
  TESTS,
  type Refused,
  testLauncher,
  testsIn,
  withMain,
  withoutRefused,
} from "./check.ts";
import { type Compiled, type Java, loadCompiler, type TeaVMProblem } from "./compiler.ts";
import { fileArguments, programLauncher } from "./launcher.ts";
import { type Outcome, runProgram } from "./program.ts";
import {
  documentDiagnostics,
  explained,
  inSource,
  isWhole,
  positions,
  shown,
  type SourceFile,
  sources,
  stackFile,
  stackLine,
} from "./sources.ts";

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
function report({ diagnostics, files }: Compiled, document: TextDocument): Item[] {
  return diagnostics.length === 0
    ? []
    : [{ kind: DIAGNOSTICS, data: documentDiagnostics(diagnostics, files, document) }];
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

/** What TeaVM says of a program that javac accepts, at the document's lines. */
function unlinked(
  problems: TeaVMProblem[],
  [own, ...files]: SourceFile[],
  document: TextDocument,
): Item {
  const { text } = document;
  const path = own?.path;
  const last = positions(text)(text.length).line;
  return {
    kind: DIAGNOSTICS,
    data: problems.map(({ severity, message, file, line }) => {
      const beside = files.find((f) => f.path === file);
      if (beside) {
        const mistake = { line: line > 0 ? line : undefined, message: explained(message) };
        return inSource(document, beside.path, [mistake], "teavm");
      }
      return {
        range:
          file === path && line > 0
            ? lineRange(text, Math.min(line - 1, last))
            : { start: ORIGIN, end: ORIGIN },
        severity: severity === "error" ? 1 : 2,
        source: "teavm",
        // Most often a method that TeaVM's library calls and does not have.
        message:
          file === path || file === null
            ? explained(message)
            : `${explained(message)} (${file.slice(file.lastIndexOf("/") + 1)}:${line})`,
      };
    }),
  };
}

/** The place of an exception in the document. */
const thrownAt = (text: string, line: number, message: string) => ({
  range: lineRange(text, line),
  severity: 1 as const,
  source: "java",
  message,
});

/** Why the browser stopped a program. */
function stopped(error: unknown): string {
  const said = error instanceof Error ? error.message : String(error);
  // The end of code that TeaVM took for one that no program reaches.
  const why = /unreachable/i.test(said)
    ? "TeaVM made wrong WebAssembly of it. That is this playground's fault, not the program's."
    : said;
  return `The browser stopped the program: ${why}`;
}

const WAITS =
  "The program was stopped: each thread that is left waits for ever, for what only another one could do (a deadlock).";

/** What the end of a run adds to its output. */
function ending(
  outcome: Outcome,
  stderr: string,
  text: string,
  /** The document's line that a stack comes through, and the name and line of the file it comes from. */
  at: (stack: string) => { line: number | undefined; file: string },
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
      items: [printed(endedWith(outcome.code))],
    };
  if (outcome.ended === "stopped")
    return { status: "error" as const, items: [printed(stopped(outcome.error))] };
  const waits = outcome.ended === "waits" ? [printed(WAITS)] : [];
  const { line, file = "" } = stderr.startsWith(UNCAUGHT) ? at(stderr) : {};
  if (line === undefined) return { status: "error" as const, items: waits };
  const [message = ""] = stderr.slice(UNCAUGHT.length).split("\n");
  return {
    status: "error" as const,
    items: [...waits, { kind: DIAGNOSTICS, data: [thrownAt(text, line, file + message)] }],
  };
}

function start(java: Java): Server {
  return {
    name: "java",
    sideBySide: ["run", "check", "bytecode"],
    produce: {
      run: async ({ document, print, stdin, argv, input, signal }) => {
        const { firstLine } = document;
        const compiled = await java.compile(sources(document.text, document.files), signal);
        const items = report(compiled, document);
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

        const opened = fileArguments(document.files);
        const starts = programLauncher(compiled.classes, main, opened.length > 0);
        if (typeof starts === "string")
          return { status: "error", items: [...items, failure(starts)] };
        const { module, problems } = await java.link(compiled, starts, signal);
        if (module === undefined)
          return {
            status: "error",
            items: [...items, unlinked(problems, compiled.files, document)],
          };

        let stderr = "";
        const outcome = await runProgram(
          module,
          {
            stdin: stdin ?? "",
            argv: [...opened, ...(argv ?? [])],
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
        const end = ending(outcome, stderr, document.text, (stack) => ({
          line: stackLine(stack, path, firstLine),
          file: stackFile(stack, path, compiled.files),
        }));
        return { status: end.status, items: [...items, ...end.items] };
      },

      check: async (run) => {
        const { document, tests: given, signal } = run;
        const { firstLine } = document;
        if (given === undefined) return "ok";
        const checks = new Checks(run);
        const program = composed(document.text, given, document.files);
        // Joined to a document that ends in the middle of a declaration, the tests would complete it: javac
        // is asked about that one alone, and refuses it as in a run.
        const whole = isWhole(document.text);
        let compiled = whole ? await java.compile(program.files, signal) : undefined;
        const refused: Refused[] = [];
        if (!compiled?.ok) {
          const alone = await java.compile(
            sources(withMain(document.text), document.files),
            signal,
          );
          if (!alone.ok) return { status: "error", items: report(alone, document) };
        }
        compiled ??= await java.compile(program.files, signal);
        // A test that is refused is left out, which may show another mistake.
        while (!compiled.ok) {
          const rest = withoutRefused(compiled.diagnostics, compiled.files, program);
          if (rest === undefined) break;
          refused.push(...rest.refused);
          compiled = await java.compile(rest.files, signal);
        }
        const [path = "", tests = ""] = [0, program.file].map((at) => compiled.files[at]?.path);
        /** The tests are at fault, not the reader's code. */
        const wrong = (message: string) => {
          checks.add({ name: program.file === 0 ? TESTS : tests, ok: false, message });
          return "error" as const;
        };
        if (!compiled.ok) return wrong(mistakes(compiled.diagnostics, compiled.files, program));
        const listings = [...compiled.classes.values()].map((c) => listClass(new Uint8Array(c)));
        const found = testsIn(listings, tests, program.firstLine, refused);
        if (typeof found === "string") return wrong(found);
        const opened = fileArguments(document.files);
        if (found.length === 0) return checks.close(program.file === 0 ? TESTS : tests);
        const { module, problems } = await java.link(
          compiled,
          testLauncher(found, opened.length > 0),
          signal,
        );
        /** Whether a line of the file (from 1) is one of the document's. */
        const isOwn = (file: string | null, line: number) =>
          file === path && (program.file !== 0 || line <= program.firstLine);
        if (module === undefined) {
          const own = problems.filter(
            ({ file, line }) => isOwn(file, line) || document.files.some((f) => f.name === file),
          );
          if (own.length === 0) return wrong(problems.map((p) => explained(p.message)).join("\n"));
          return { status: "error", items: [unlinked(own, compiled.files, document)] };
        }

        const isBeside = (file: string) =>
          document.files.some(({ name }) => name.split("/").at(-1) === file);
        const places = new Map<number, Diagnostic>();
        const mark = secret();
        const failed = (message: string, stack: string) => {
          const line = stackLine(stack, path, firstLine);
          if (line !== undefined && !places.has(line))
            places.set(
              line,
              thrownAt(
                document.text,
                line,
                stackFile(stack, path, sources("", document.files)) +
                  (message.split("\n")[0] ?? ""),
              ),
            );
          return message;
        };
        const reported = new Report(checks, failed, mark);
        while (!reported.ended) {
          const first = reported.begun;
          const outcome = await runProgram(
            module,
            {
              stdin: "",
              argv: [mark, `${first}`, ...opened],
              ask: async () => null,
              place: (file, line) =>
                isOwn(file, line)
                  ? shown({ file, line }, path, firstLine)
                  : { file: isBeside(file) ? file : TESTS, line },
              signal,
            },
            // What the program prints is not shown (docs/plan.md L67).
            (stream, text) => {
              if (stream === "stderr") reported.write(text);
            },
          );
          reported.stop(
            outcome.ended === "stopped"
              ? stopped(outcome.error)
              : outcome.ended === "exit"
                ? `The program ended here with exit code ${outcome.code}.`
                : "The test waits for ever.",
          );
          if (!reported.ended && reported.begun === first)
            return wrong("The program ended before its first test.");
        }
        const items = places.size > 0 ? [{ kind: DIAGNOSTICS, data: [...places.values()] }] : [];
        return { status: checks.close(program.file === 0 ? TESTS : tests), items };
      },

      bytecode: async ({ document, signal }) => {
        const compiled = await java.compile(sources(document.text, document.files), signal);
        if (!compiled.ok) return { status: "error", items: report(compiled, document) };
        const path = compiled.files[0]?.path;
        const source = document.text.split(/\r\n|\n|\r/);
        const texts: string[] = [];
        const mappings: { from: unknown; to: unknown }[] = [];
        let line = 0;
        for (const content of compiled.classes.values()) {
          const listing = listClass(new Uint8Array(content));
          // The reader's classes, not the page's own.
          const own = listing.lines.filter((l) => l.source >= document.firstLine);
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
  };
}

serve(loadCompiler({ links: true }).then(start));
