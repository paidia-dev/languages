/**
 * The run worker of the Scheme package: serves the outputs `run`, `check` and `expand`
 * with Chibi-Scheme built to WebAssembly (`chibi.ts`).
 *
 * `run` reads the whole program first. If the reader finds an error (an
 * unclosed parenthesis, an unterminated string) nothing runs: the errors are
 * the output. Otherwise each top-level form is evaluated in order in a fresh
 * environment, as a read-eval-print loop does: what the form writes is shown
 * as it writes it, then its values as `=> value`, one a line, unless it has none
 * (a `define`, a `display`) or the form is in the page's hidden lines. A program
 * that begins with an `import` has only what it imports. An error ends the run:
 * its message with the procedure and the line, and the calls that led there, on
 * stderr, status `error` and a diagnostic at that line. `(exit)` ends it, and its
 * code decides the status. The reader's input text is what `(read-line)` and
 * the like read from the current input port, and their arguments follow
 * `main.scm` in `(command-line)`. An `import` finds the libraries a site added
 * (`library.ts`) beside Chibi's own. Nothing can interrupt a program that never ends
 * (no SharedArrayBuffer, no threads): that is the host's timeout, which
 * restarts the worker (the framework's docs/protocol.md §4.4).
 *
 * `check` evaluates the page's tests after the program in the same way, by the library
 * (chibi test) (`driver.scm`, docs/plan.md L67).
 *
 * `expand` shows the top-level forms at the cursor with their macros
 * expanded, in Chibi's core forms: `let` is a `lambda` applied, `cond` is
 * `if`. The program's own macros, imports and record types are evaluated
 * first, as the editor's diagnostics do (`program.ts`); nothing else of it is.
 */
import type { Item, Range } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { Checks, Report } from "../checks.ts";
import { endedWith } from "../ended.ts";
import { available, listLibraries, readLibraries } from "../libraries.ts";
import { type Answer, type Chibi, startChibi } from "./chibi.ts";
import DRIVER from "./driver.scm?raw";
import type { SchemeLibrary } from "./library.ts";
import { definitions, firstImport, isDeclaration, missingImport } from "./program.ts";
import { type Datum, Lines, type Read, read } from "./reader.ts";
import { learn } from "./standard.ts";

const CODE = "application/vnd.playground.code+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

const TESTS = "tests.scm";

const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text },
});
/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const ending = (text: string): Item => ({ ...stderr(text), id: "end" });

/** Errors at places of the program, as an item. */
const marks = (found: { range: Range; message: string }[]): Item => ({
  kind: DIAGNOSTICS,
  data: found.map((d) => ({ ...d, severity: 1, source: "scheme" })),
});

/** The errors that the reader finds in a program. */
const unread = ({ errors }: Read, lines: Lines) =>
  errors.map((e) => ({ range: lines.range(e), message: e.message }));

/** The form whose evaluation failed: what to say, and where. */
interface Failure {
  message: string;
  /** What Chibi was at, in the text of the program. */
  at: Datum;
  /** The calls that led there, by line from 0, the innermost first; `[0]` is the place itself. */
  calls: { name?: string; line: number }[];
}

/** The outermost datum that starts on a line. */
function startingAt(line: number, data: readonly Datum[], lines: Lines): Datum | undefined {
  for (const datum of data) {
    if (lines.position(datum.start).line === line) return datum;
    if (lines.position(datum.end).line < line) continue;
    const inner = datum.type === "list" ? datum.items : datum.type === "quoted" && datum.datum;
    const found = inner && startingAt(line, Array.isArray(inner) ? inner : [inner], lines);
    if (found) return found;
  }
  return undefined;
}

/** What to say of `form` of the program `forms`, which ended with `error` in `scheme`. */
function explain(
  scheme: Chibi,
  { error = "", calls = [] }: Answer,
  form: Datum,
  forms: readonly Datum[],
  text: string,
  lines: Lines,
): Failure {
  const own = calls.map(({ line, ...call }) => ({ ...call, line: line - 1 }));
  const [first = { line: lines.position(form.start).line }] = own;
  const at = startingAt(first.line, forms, lines) ?? form;
  const around = forms.find((f) => f.start <= at.start && at.end <= f.end) ?? form;
  // What a macro prints when the form is expanded once more is for nobody.
  scheme.onPrint(() => {});
  const hint = missingImport(scheme, error, around, text);
  return {
    message: hint ? `${error}. ${hint}` : error,
    at,
    calls: own.length > 0 ? own : [first],
  };
}

/** The calls shown of a long way there: its two ends. */
const [INNER, OUTER] = [8, 3];

/** The error in words: `Error in f (line 2): …`, and a line for each call that led there. */
function report({ message, calls }: Failure, place: (line: number) => string): string {
  const [at, ...from] = calls;
  const where = `Error${at?.name ? ` in ${at.name}` : ""} (${place(at?.line ?? 0)}): ${message}`;
  const led = from.map((c) => `  called from ${c.name ? `${c.name}, ` : ""}${place(c.line)}`);
  if (led.length > INNER + OUTER + 1) led.splice(INNER, led.length - INNER - OUTER, "  …");
  return `${[where, ...led].join("\n")}\n`;
}

/** `strings` as the list Scheme's reader takes: a string literal for each. */
function schemeList(strings: string[]): string {
  const quoted = strings.map((text) => {
    let literal = '"';
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0;
      if (char === '"' || char === "\\") literal += `\\${char}`;
      else if (code < 32 || code === 127) literal += `\\x${code.toString(16)};`;
      else literal += char;
    }
    return `${literal}"`;
  });
  return `(${quoted.join(" ")})`;
}

async function start(): Promise<Server> {
  const libraries = await listLibraries();
  const held = await readLibraries<SchemeLibrary>(libraries);
  for (const { names } of held) learn(names);
  const files = Object.assign({}, ...held.map((l) => l.files));
  const begin = () => startChibi(DRIVER, files, available(libraries));

  // A run uses the interpreter and replaces it with a new one (started while
  // the reader looks at the output): a program that redefines `car` with
  // `set!` changes the library's own binding, which no environment of its own
  // contains, and the next run starts clean whatever this one did.
  let next = begin();
  await next;
  const take = (): Promise<Chibi> => {
    // Replaced before anything waits: a second run in the meantime gets its own.
    const mine = next;
    next = begin();
    return mine;
  };

  return {
    name: "scheme",
    reset() {},
    produce: {
      async run({ document: { text, firstLine }, print, signal, stdin, argv }) {
        // The document may start with the page's hidden lines: the reader's are counted from 1.
        const place = (line: number) =>
          line < firstLine ? `line ${line + 1} of the setup` : `line ${line - firstLine + 1}`;

        // Read everything first: a program with a read error does not run.
        const program = read(text);
        const { forms } = program;
        const lines = new Lines(text);
        const wrong = unread(program, lines);
        if (wrong.length > 0)
          return {
            status: "error",
            items: [
              ...wrong.map((e) => stderr(`Error (${place(e.range.start.line)}): ${e.message}\n`)),
              marks(wrong),
            ],
          };

        const scheme = await take();
        scheme.call("i", stdin ?? "");
        scheme.call("v", schemeList(argv ?? []));
        scheme.call("r", firstImport(text, forms));
        // Whether what is printed so far ends inside a line: a value starts on a new one.
        let inLine = false;
        const show = (stream: "stdout" | "stderr", printed: string) => {
          print(stream, printed);
          inLine = !printed.endsWith("\n");
        };
        scheme.onPrint(show);
        for (const form of forms) {
          if (signal.aborted) return "error";
          const { line } = lines.position(form.start);
          const answer = scheme.eval("main.scm", line + 1, text.slice(form.start, form.end));
          if (answer.error !== undefined) {
            const failure = explain(scheme, answer, form, forms, text, lines);
            return {
              status: "error",
              items: [
                ending(report(failure, place)),
                marks([{ range: lines.range(failure.at), message: failure.message }]),
              ],
            };
          }
          if (answer.exit !== undefined) {
            return answer.exit === 0
              ? "ok"
              : { status: "error", items: [ending(`${endedWith(answer.exit)}\n`)] };
          }
          if (line < firstLine) continue;
          for (const value of answer.values ?? [])
            show("stdout", `${inLine ? "\n" : ""}=> ${value}\n`);
        }
        return "ok";
      },

      async check(asked) {
        const {
          signal,
          document: { text },
          tests: given,
        } = asked;
        if (given === undefined) return "ok";
        const checks = new Checks(asked);
        const report = new Report(checks, (message) =>
          // Chibi prints this one, with the place in its library that the error went through.
          message
            .replace(/^(an error outside of a test: )ERROR(?: on line \d+ of file \S+)?: /, "$1")
            .trimEnd(),
        );
        /** The tests are at fault, not the reader's code. */
        const wrong = (message: string) => {
          checks.add({ name: TESTS, ok: false, message });
          return "error" as const;
        };
        const ended = (code: number) => `the program ended here: (exit ${code})`;

        const program = read(text);
        const lines = new Lines(text);
        const own = unread(program, lines);
        if (own.length > 0) return { status: "error", items: [marks(own)] };
        const tests = read(given);
        const testLines = new Lines(given);
        const line = (at: number) => `line ${testLines.position(at).line + 1}: `;
        const [mistake] = tests.errors;
        if (mistake) return wrong(line(mistake.start) + mistake.message);

        const scheme = await take();
        scheme.onReport((text) => report.write(text));
        scheme.call("r", firstImport(text, program.forms));
        for (const form of program.forms) {
          if (signal.aborted) return "error";
          const { line } = lines.position(form.start);
          const answer = scheme.eval("main.scm", line + 1, text.slice(form.start, form.end));
          if (answer.exit !== undefined) return wrong(ended(answer.exit));
          if (answer.error === undefined) continue;
          const { at, message } = explain(scheme, answer, form, program.forms, text, lines);
          return { status: "error", items: [marks([{ range: lines.range(at), message }])] };
        }
        scheme.call("m");
        for (const form of tests.forms) {
          if (signal.aborted) return "error";
          const { line: at } = testLines.position(form.start);
          const { error, exit } = scheme.eval(TESTS, at + 1, given.slice(form.start, form.end));
          const why = exit === undefined ? error : ended(exit);
          // What the heap or the stack had no room for ends a test without a word of its own.
          if (why !== undefined && !report.stop(why)) return wrong(line(form.start) + why);
          if (scheme.over) return "error";
        }
        return checks.close(TESTS);
      },

      async expand({ document, range }) {
        const { text } = document;
        const lines = new Lines(text);
        const { forms } = read(text);
        const from = range ? lines.offset(range.start) : 0;
        const to = range ? lines.offset(range.end) : text.length;
        const targets = forms.filter((f) => f.start <= to && f.end >= from);
        const [last] = targets.slice(-1);
        if (!last)
          return {
            status: "ok",
            items: [{ kind: "text/plain", data: "Put the cursor in a top-level form." }],
          };

        let scheme = await next;
        if (scheme.over) {
          next = begin();
          scheme = await next;
        }
        scheme.call("r", firstImport(text, forms));
        const names = new Set<string>();
        for (const form of forms) for (const { atom } of definitions(form)) names.add(atom.text);
        scheme.call("d", [...names].join("\n"));

        const items: Item[] = [];
        for (const form of forms) {
          if (form.start > last.end) break;
          if (form.type === "list" && !form.closed) continue;
          const source = text.slice(form.start, form.end);
          const target = targets.includes(form);
          if (scheme.over) break;
          if (isDeclaration(form)) scheme.eval("main.scm", 1, source);
          if (!target) continue;
          if (isDeclaration(form)) {
            items.push(codeItem(source, form, lines));
            continue;
          }
          const answer = scheme.call("x", source);
          if (answer.error !== undefined)
            return {
              status: "error",
              items: [marks([{ range: lines.range(form), message: answer.error }])],
            };
          items.push(codeItem(answer.text ?? "", form, lines));
        }
        return { status: "ok", items };
      },
    },
  };
}

/** A code item for the text of an expanded form, linked to the form it came from. */
function codeItem(text: string, form: Datum, document: Lines): Item {
  const own = new Lines(text);
  return {
    kind: CODE,
    data: {
      language: "scheme",
      text,
      mappings: [
        {
          from: own.range({ start: 0, end: text.length }),
          to: document.range(form),
        },
      ],
    },
  };
}

serve(start());
