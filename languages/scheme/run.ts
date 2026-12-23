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
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Checks, Report, testsOf } from "../checks.ts";
import { available, listLibraries, readLibraries } from "../libraries.ts";
import { type Chibi, startChibi } from "./chibi.ts";
import DRIVER from "./driver.scm?raw";
import type { SchemeLibrary } from "./library.ts";
import { definitions, isDeclaration } from "./program.ts";
import { atoms, type Datum, Lines, read } from "./reader.ts";
import { importHint, learn } from "./standard.ts";

interface Config {
  outputs: OutputDecl[];
}

const world = (
  globalThis as unknown as {
    playground: { starting(promise: PromiseLike<unknown>): void };
  }
).playground;

const CODE = "application/vnd.playground.code+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** One piece of the program: a hidden or visible context file, or the document. */
interface Part {
  name: string;
  text: string;
  /** Whether what it prints is shown. */
  shown: boolean;
  /** Whether a diagnostic can point into it (the document). */
  editable: boolean;
}

/** The page's code before the program, and the program. */
const partsOf = ({ document, context }: Pick<ProduceContext, "document" | "context">): Part[] => [
  ...context
    .filter((c) => c.role === "prelude" || c.role === "setup")
    .map((c) => ({
      name: c.name,
      text: c.text,
      shown: c.role === "prelude",
      editable: false,
    })),
  { name: "the program", text: document.text, shown: true, editable: true },
];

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

async function start(config: Config): Promise<void> {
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

  serve({
    name: "scheme",
    outputs: config.outputs,
    reset() {},
    produce: {
      async run({ document, context, emit, signal, stdin, argv, firstLine }) {
        // The document may start with the page's hidden lines: the reader's are counted from 1.
        const place = (part: Part, line: number) => {
          if (!part.editable) return `line ${line + 1} in ${part.name}`;
          return line < firstLine
            ? `line ${line + 1} of the setup`
            : `line ${line - firstLine + 1}`;
        };
        const parts = partsOf({ document, context });

        // Read everything first: a program with a read error does not run.
        const programs: { part: Part; forms: Datum[]; lines: Lines }[] = [];
        const failures: Item[] = [];
        const diagnostics: unknown[] = [];
        for (const part of parts) {
          const result = read(part.text);
          const lines = new Lines(part.text);
          programs.push({ part, forms: result.forms, lines });
          for (const e of result.errors) {
            const where = place(part, lines.position(e.start).line);
            failures.push(stderr(`Error (${where}): ${e.message}\n`));
            if (part.editable)
              diagnostics.push({
                range: lines.range(e),
                severity: 1,
                message: e.message,
                source: "scheme",
              });
          }
        }
        if (failures.length > 0) {
          if (diagnostics.length > 0) failures.push({ kind: DIAGNOSTICS, data: diagnostics });
          return { status: "error", items: failures };
        }

        const scheme = await take();
        scheme.call("i", stdin ?? "");
        scheme.call("v", schemeList(argv ?? []));
        scheme.call("r");
        // Whether what is printed so far ends inside a line: a value starts on a new one.
        let inLine = false;
        for (const { part, forms, lines } of programs) {
          for (const form of forms) {
            if (signal.aborted) return "error";
            const answer = scheme.call("e", part.text.slice(form.start, form.end));
            const { line } = lines.position(form.start);
            let printed = answer.out ?? "";
            if (answer.value !== undefined && part.editable && line >= firstLine) {
              if (printed === "" ? inLine : !printed.endsWith("\n")) printed += "\n";
              printed += `=> ${answer.value}\n`;
            }
            if (part.shown) {
              if (printed !== "") {
                emit([stdout(printed)]);
                inLine = !printed.endsWith("\n");
              }
              if (answer.err) {
                emit([stderr(answer.err)]);
                inLine = false;
              }
            }
            if (answer.error !== undefined) {
              const where = place(part, line);
              const hint = answer.error.startsWith("undefined variable")
                ? missingImport(form, forms, part.text)
                : undefined;
              const message = hint ? `${answer.error}. ${hint}` : answer.error;
              const items: Item[] = [ending(`Error (${where}): ${message}\n`)];
              if (part.editable)
                items.push({
                  kind: DIAGNOSTICS,
                  data: [
                    {
                      range: lines.range(form),
                      severity: 1,
                      message,
                      source: "scheme",
                    },
                  ],
                });
              return { status: "error", items };
            }
            if (answer.exit !== undefined) {
              return answer.exit === 0
                ? "ok"
                : {
                    status: "error",
                    items: [ending(`The program exited with code ${answer.exit}.\n`)],
                  };
            }
          }
        }
        return "ok";
      },

      async check(asked) {
        const { signal } = asked;
        const given = testsOf(asked.context);
        if (given === undefined) return "ok";
        const checks = new Checks(asked);
        const report = new Report(checks, (message) =>
          // Chibi prints this one, with the place in its library that the error went through.
          message
            .replace(/^(an error outside of a test: )ERROR(?: on line \d+ of file \S+)?: /, "$1")
            .trimEnd(),
        );
        /** The tests are at fault, or the page's code, not the reader's. */
        const wrong = (message: string, name = TESTS) => {
          checks.add({ name, ok: false, message });
          return "error" as const;
        };
        /** The reader's code is at fault. */
        const own = (found: { range: unknown; message: string }[]) => ({
          status: "error" as const,
          items: [
            {
              kind: DIAGNOSTICS,
              data: found.map((d) => ({ ...d, severity: 1, source: "scheme" })),
            },
          ],
        });
        const ended = (code: number) => `the program ended here: (exit ${code})`;

        const programs = partsOf(asked).map((part) => ({
          part,
          lines: new Lines(part.text),
          ...read(part.text),
        }));
        for (const { part, lines, errors } of programs) {
          const [first] = errors;
          if (first === undefined) continue;
          if (!part.editable) return wrong(first.message, part.name);
          return own(errors.map((e) => ({ range: lines.range(e), message: e.message })));
        }
        const tests = read(given);
        const lines = new Lines(given);
        const line = (at: number) => `line ${lines.position(at).line + 1}: `;
        const [mistake] = tests.errors;
        if (mistake) return wrong(line(mistake.start) + mistake.message);

        const scheme = await take();
        scheme.onReport((text) => report.write(text));
        scheme.call("r");
        for (const { part, lines, forms } of programs)
          for (const form of forms) {
            if (signal.aborted) return "error";
            const { error, exit } = scheme.call("e", part.text.slice(form.start, form.end));
            if (exit !== undefined) return wrong(ended(exit));
            if (error === undefined) continue;
            if (!part.editable) return wrong(error, part.name);
            const hint = error.startsWith("undefined variable")
              ? missingImport(form, forms, part.text)
              : undefined;
            return own([{ range: lines.range(form), message: hint ? `${error}. ${hint}` : error }]);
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
              items: [
                {
                  kind: DIAGNOSTICS,
                  data: [
                    {
                      range: lines.range(form),
                      severity: 1,
                      message: answer.error,
                      source: "scheme",
                    },
                  ],
                },
              ],
            };
          items.push(codeItem(answer.text ?? "", form, lines));
        }
        return { status: "ok", items };
      },
    },
  });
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

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
