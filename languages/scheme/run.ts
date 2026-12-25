/**
 * The run worker of the Scheme package: serves the outputs `run`, `check` and `expand`
 * with Chibi-Scheme built to WebAssembly (`chibi.ts`).
 *
 * `run` reads the whole program first. If the reader finds an error (an
 * unclosed parenthesis, an unterminated string) nothing runs: the errors are
 * the output. Otherwise each top-level form is evaluated in order in a fresh
 * environment, as a read-eval-print loop does: what the form writes is
 * printed, then its value as `=> value` unless it has none (a `define`, a
 * `display`) or the form is in the page's hidden lines. An error ends the run
 * with its message on stderr, status `error` and a diagnostic at the form that
 * failed. `(exit)` ends it, and its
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
import { type Chibi, startChibi } from "./chibi.ts";
import DRIVER from "./driver.scm?raw";
import type { SchemeLibrary } from "./library.ts";
import { definitions, isDeclaration } from "./program.ts";
import { atoms, type Datum, Lines, type Read, read } from "./reader.ts";
import { importHint, learn } from "./standard.ts";

const CODE = "application/vnd.playground.code+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

const TESTS = "tests.scm";

const stdout = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stdout", text },
});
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

/** The import that a form with an undefined variable lacks, if a library here has a name it uses. */
function missingImport(form: Datum, program: readonly Datum[], text: string): string | undefined {
  const own = new Set(program.flatMap((f) => definitions(f).map(({ atom }) => atom.text)));
  for (const { atom, quoted } of atoms(form)) {
    const hint = quoted || own.has(atom.text) ? undefined : importHint(atom.text, text);
    if (hint) return hint;
  }
  return undefined;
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
      async run({ document: { text, firstLine }, emit, signal, stdin, argv }) {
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
        scheme.call("r");
        // Whether what is printed so far ends inside a line: a value starts on a new one.
        let inLine = false;
        for (const form of forms) {
          if (signal.aborted) return "error";
          const answer = scheme.call("e", text.slice(form.start, form.end));
          const { line } = lines.position(form.start);
          let printed = answer.out ?? "";
          if (answer.value !== undefined && line >= firstLine) {
            if (printed === "" ? inLine : !printed.endsWith("\n")) printed += "\n";
            printed += `=> ${answer.value}\n`;
          }
          if (printed !== "") {
            emit([stdout(printed)]);
            inLine = !printed.endsWith("\n");
          }
          if (answer.err) {
            emit([stderr(answer.err)]);
            inLine = false;
          }
          if (answer.error !== undefined) {
            const hint = answer.error.startsWith("undefined variable")
              ? missingImport(form, forms, text)
              : undefined;
            const message = hint ? `${answer.error}. ${hint}` : answer.error;
            return {
              status: "error",
              items: [
                ending(`Error (${place(line)}): ${message}\n`),
                marks([{ range: lines.range(form), message }]),
              ],
            };
          }
          if (answer.exit !== undefined) {
            return answer.exit === 0
              ? "ok"
              : {
                  status: "error",
                  items: [ending(`${endedWith(answer.exit)}\n`)],
                };
          }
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
        scheme.call("r");
        for (const form of program.forms) {
          if (signal.aborted) return "error";
          const { error, exit } = scheme.call("e", text.slice(form.start, form.end));
          if (exit !== undefined) return wrong(ended(exit));
          if (error === undefined) continue;
          const hint = error.startsWith("undefined variable")
            ? missingImport(form, program.forms, text)
            : undefined;
          const message = hint ? `${error}. ${hint}` : error;
          return { status: "error", items: [marks([{ range: lines.range(form), message }])] };
        }
        for (const form of tests.forms) {
          if (signal.aborted) return "error";
          const { error, exit } = scheme.call("t", given.slice(form.start, form.end));
          const why = exit === undefined ? error : ended(exit);
          // What the heap or the stack had no room for ends a test without a word of its own.
          if (why !== undefined && !report.stop(why)) return wrong(line(form.start) + why);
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

        const scheme = await next;
        scheme.call("r");
        const names = new Set<string>();
        for (const form of forms) for (const { atom } of definitions(form)) names.add(atom.text);
        scheme.call("d", [...names].join("\n"));

        const items: Item[] = [];
        for (const form of forms) {
          if (form.start > last.end) break;
          if (form.type === "list" && !form.closed) continue;
          const source = text.slice(form.start, form.end);
          const target = targets.includes(form);
          if (isDeclaration(form)) scheme.call("s", source);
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
