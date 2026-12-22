/**
 * The language worker of the Scheme package: diagnostics, hover and completion,
 * in a worker of its own so that a program that never ends restarts the
 * runner (`run.ts`) and not the editor.
 *
 * Diagnostics never run a program. The reader (`reader.ts`) finds unclosed or
 * stray parentheses, unterminated strings and comments, and bad `#` syntax.
 * Then Chibi, as WebAssembly (`chibi.ts`), is told the program's imports,
 * macros and record types (evaluated: they bind names and nothing else) and
 * expands and analyses every other form without running it: an error of
 * the expansion (a malformed `if`, no matching `syntax-rules` pattern) is an
 * error at the form, and a global name that is used and defined nowhere is a
 * warning at the name. A macro whose transformer is a procedure
 * (`er-macro-transformer`) would run the program's own code, so a form that
 * defines or uses one is left alone (`procedural`, program.ts). Each analysis
 * gives up after two seconds, so that a macro that never stops expanding
 * does not hang the worker.
 *
 * Hover and completion know the names the program defines, those of R7RS and,
 * where the program imports them, those of miniKanren (`standard.ts`) and of
 * the libraries a site added (`library.ts`).
 */
import {
  type CompletionItem,
  type Diagnostic,
  type Document,
  type Position,
  serve,
} from "@paidia/worker";
import { available, listLibraries, readLibraries } from "../libraries.ts";
import { type Chibi, startChibi } from "./chibi.ts";
import DRIVER from "./driver.scm?raw";
import type { SchemeLibrary } from "./library.ts";
import { definitions, prepare } from "./program.ts";
import { type Atom, atomAt, atoms, type Datum, Lines, read } from "./reader.ts";
import { importHint, learn, type Standard, STANDARD, standard } from "./standard.ts";

const world = (
  globalThis as unknown as {
    playground: { starting(promise: PromiseLike<unknown>): void };
  }
).playground;

let chibi: Chibi | undefined;
/** What a site's libraries define, by the name a program imports: `(greeting polite)`. */
const modules = new Map<string, Standard[]>();

async function start() {
  const libraries = await listLibraries();
  const held = await readLibraries<SchemeLibrary>(libraries);
  for (const { names } of held) learn(names);
  for (const name of libraries.flatMap((l) => l.modules))
    modules.set(
      name,
      held.flatMap((l) => l.names).filter((entry) => entry.library === name),
    );
  const files = Object.assign({}, ...held.map((l) => l.files));
  chibi = await startChibi(DRIVER, files, available(libraries));
}
world.starting(start());

const SOURCE = "scheme";
const ERROR = 1;
const WARNING = 2;

function diagnose(document: Document): Diagnostic[] {
  const { text } = document;
  const lines = new Lines(text);
  const { forms, errors } = read(text);
  const found: Diagnostic[] = errors.map((e) => ({
    range: lines.range(e),
    severity: ERROR,
    message: e.message,
    source: SOURCE,
  }));
  if (!chibi) return found;

  const prepared = prepare(chibi, text, forms);
  for (const [form, message] of prepared.errors)
    found.push({ range: lines.range(form), severity: ERROR, message, source: SOURCE });
  for (const [form, names] of prepared.unbound) {
    const unbound = new Set(names);
    for (const { atom, quoted } of atoms(form)) {
      if (quoted || !unbound.has(atom.text)) continue;
      const hint = importHint(atom.text, text);
      found.push({
        range: lines.range(atom),
        severity: WARNING,
        message: `${atom.text} is used but defined nowhere${hint ? `. ${hint}` : ""}`,
        source: SOURCE,
      });
    }
  }
  return found;
}

/** A name the program defines: where, and how it is written there. */
interface Defined {
  name: string;
  /** `(fact n)` for a procedure, the name for a variable or keyword. */
  signature: string;
  kind: "procedure" | "variable" | "syntax" | "record";
  atom: Atom;
}

function defined(text: string, forms: readonly Datum[]): Defined[] {
  const found: Defined[] = [];
  for (const form of forms) {
    for (const { atom, pattern } of definitions(form)) {
      found.push({
        name: atom.text,
        signature: pattern ? text.slice(pattern.start, pattern.end) : atom.text,
        kind: pattern ? "procedure" : "variable",
        atom,
      });
    }
    if (form.type !== "list") continue;
    const [head, ...rest] = form.items;
    if (head?.type !== "atom") continue;
    if (head.text === "define-syntax" && rest[0]?.type === "atom")
      found.push({ name: rest[0].text, signature: rest[0].text, kind: "syntax", atom: rest[0] });
    if (head.text === "define-record-type") {
      const names: Atom[] = [];
      const first = (d: Datum | undefined) =>
        d?.type === "atom"
          ? d
          : d?.type === "list" && d.items[0]?.type === "atom"
            ? d.items[0]
            : undefined;
      for (const spec of [rest[0], rest[1], rest[2]]) {
        const atom = first(spec);
        if (atom && atom.text !== "#f") names.push(atom);
      }
      for (const field of rest.slice(3))
        if (field.type === "list")
          for (const accessor of field.items.slice(1))
            if (accessor.type === "atom") names.push(accessor);
      for (const atom of names)
        found.push({ name: atom.text, signature: atom.text, kind: "record", atom });
    }
  }
  return found;
}

function hover(document: Document, position: Position): string | null {
  const { text } = document;
  const lines = new Lines(text);
  const offset = lines.offset(position);
  const { forms } = read(text);
  const atom = forms.map((form) => atomAt(form, offset)).find((a) => a !== undefined);
  if (!atom) return null;

  const own = defined(text, forms).find((d) => d.name === atom.text);
  if (own) {
    const what =
      own.kind === "procedure"
        ? "A procedure"
        : own.kind === "syntax"
          ? "A macro"
          : own.kind === "record"
            ? "Part of a record type"
            : "A variable";
    return `\`\`\`scheme\n${own.signature}\n\`\`\`\n\n${what}.`;
  }
  for (const [name, entries] of modules)
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1))
      if (at <= offset && offset <= at + name.length)
        return `\`\`\`scheme\n(import ${name})\n\`\`\`\n\n${entries.map((e) => `\`${e.name}\``).join(", ")}`;
  const entry = standard(atom.text, text);
  if (!entry) return null;
  return `\`\`\`scheme\n${entry.signature}\n\`\`\`\n\n${entry.description}\n\n*${entry.library}*`;
}

const KIND = { function: 3, variable: 6, keyword: 14, class: 7 } as const;

function completion(document: Document): CompletionItem[] {
  const { forms } = read(document.text);
  const own = defined(document.text, forms);
  const names = new Set(own.map((d) => d.name));
  return [
    ...own.map((d) => ({
      label: d.name,
      kind:
        d.kind === "procedure"
          ? KIND.function
          : d.kind === "syntax"
            ? KIND.keyword
            : d.kind === "record"
              ? KIND.class
              : KIND.variable,
      detail: d.signature === d.name ? "defined here" : `${d.signature}, defined here`,
    })),
    ...STANDARD.filter((s) => !names.has(s.name) && standard(s.name, document.text) === s).map(
      (s) => ({
        label: s.name,
        kind: s.kind === "syntax" ? KIND.keyword : KIND.function,
        detail: `${s.signature}  ${s.library}`,
        documentation: s.description,
      }),
    ),
  ];
}

serve({
  name: "scheme",
  diagnose,
  hover,
  completion,
});
