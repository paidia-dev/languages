/**
 * The language worker of the Common Lisp package: errors and warnings, hover, completion and
 * definitions, in a worker of its own, so that no program keeps the editor waiting.
 *
 * Nothing of the document is run. ./reader.ts finds what is not closed; then ECL reads each form
 * and compiles it to bytecode, with the macros that ECL itself defines and without evaluating it
 * (`check` in driver.lisp): the compiler's errors, and the functions and variables that are used and
 * defined nowhere. Only `defpackage` and `in-package` are evaluated, for they say how the names after
 * them are read, and a `require` of one of the site's own libraries. A form is not compiled if that
 * would run code of the document (`runs` in driver.lisp) or if it names a macro the document defines.
 */
import {
  type CompletionItem,
  type Diagnostic,
  type Document,
  type Position,
  serve,
} from "@paidia/worker";
import { Lines } from "../scheme/reader.ts";
import { type Ecl, startEcl } from "./ecl.ts";
import { fetchLibraries } from "./libraries.ts";
import { type Defined, definitions, locals } from "./names.ts";
import { type Problem, marks } from "./places.ts";
import { type Atom, changesReader, type Datum, nameOf, read, within } from "./reader.ts";
import { isCalled, signature, type Word, written } from "./words.ts";

const scope = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
  importScripts(...paths: string[]): void;
};

let words: Word[] = [];
const byName = new Map<string, Word[]>();
let ecl: Ecl | undefined;
let told: (what: string, text: string) => void = () => {};

async function start(): Promise<void> {
  scope.importScripts("ecl.js");
  const bytes = async (file: string) => new Uint8Array(await (await fetch(file)).arrayBuffer());
  const [module, driver, help, more, list] = await Promise.all([
    WebAssembly.compileStreaming(fetch("ecl.wasm")),
    bytes("driver.lisp"),
    // Where ECL has the parameters of its functions, too.
    bytes("help.doc"),
    fetchLibraries(),
    fetch("words.json").then((r) => r.json() as Promise<Word[]>),
  ]);
  words = list;
  for (const word of words) {
    const name = word.name.toUpperCase();
    byName.set(name, [...(byName.get(name) ?? []), word]);
  }
  ecl = await startEcl(
    { module, driver, help, more },
    { print: () => {}, told: (what, text) => told(what, text) },
  );
}
scope.playground.starting(start());

/** What is not read: `#.` runs code, `#1=` can hold itself, and `1d99999999` takes too long. */
const unreadable = (datum: Datum) =>
  datum.type === "marked"
    ? /^#(\.|\d+=)/.test(datum.mark)
    : datum.type === "atom" && /^[+-]?[\d.]+[defls][+-]?\d{6,}$/i.test(datum.text);

const SEVERITY = { error: 1, warning: 2, hint: 4 } as const;

async function diagnose(document: Document): Promise<Diagnostic[]> {
  const { text } = document;
  const { forms, errors } = read(text);
  const problems: Problem[] = errors.map((e) => ({ ...e, severity: "error" }));
  const own = definitions(text, forms);
  const macros = new Set(own.filter((d) => d.kind === "macro").map((d) => d.name));

  const requests: string[] = [];
  for (const form of forms) {
    const source = text.slice(form.start, form.end);
    if (errors.some((e) => e.start >= form.start && e.start < form.end)) continue;
    let whole = true;
    let readable = true;
    for (const datum of within(form)) {
      if (unreadable(datum)) readable = false;
      if (datum.type === "atom" && macros.has(nameOf(datum).name) && datum !== definedBy(form))
        whole = false;
    }
    if (readable) requests.push(`(${form.start} ${lisp(source)} ${whole ? "t" : "nil"})`);
    const change = changesReader(form);
    if (change && form !== forms.at(-1)) {
      problems.push({
        start: change.start,
        end: change.end,
        severity: "hint",
        message: "This may change how the text after this form is read, so that is not checked",
      });
      break;
    }
  }

  if (ecl) {
    const said: [what: string, text: string][] = [];
    told = (what, text) => said.push([what, text]);
    const ending = await ecl.call("check", `(${requests.join(" ")})`);
    // Its stack was full, of a form nested too deeply: a new one for the next text.
    if (ending) {
      ecl = undefined;
      await start();
    }
    problems.push(...marks(text, forms, own, said));
  }
  const lines = new Lines(text);
  return problems.map(({ message, severity, ...span }) => ({
    range: lines.range(span),
    severity: SEVERITY[severity],
    source: "common-lisp",
    message,
  }));

  function definedBy(form: (typeof forms)[number]): Atom | undefined {
    return own.find((d) => d.atom.start >= form.start && d.atom.end <= form.end)?.atom;
  }
}

/** A text as a string that Common Lisp reads. */
const lisp = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;

/** The symbol at an offset, with the form it is in. */
function symbolAt(text: string, offset: number) {
  const { forms } = read(text);
  const form = forms.find((f) => f.start <= offset && offset <= f.end);
  if (!form) return { forms };
  for (const datum of within(form))
    if (datum.type === "atom" && datum.start <= offset && offset <= datum.end)
      return { forms, form, atom: datum };
  return { forms, form };
}

const code = (text: string) => `\`\`\`common-lisp\n${text}\n\`\`\``;

function describe(defined: Defined): string {
  const { kind, documentation } = defined;
  const what = `A${/^[aeiou]/.test(kind) ? "n" : ""} ${kind} of this program.`;
  return [code(defined.signature), documentation ?? what].join("\n\n");
}

function describeWord(word: Word): string {
  const where = word.package === "COMMON-LISP" ? "" : `, package \`${word.package}\``;
  const kind = `*${word.kind[0]?.toUpperCase()}${word.kind.slice(1)}*${where}`;
  const { documentation } = word;
  // ECL lays its documentation out with spaces, which Markdown would not keep.
  const told =
    documentation && /^ {2}/m.test(documentation)
      ? `\`\`\`text\n${documentation}\n\`\`\``
      : documentation;
  return [code(signature(word)), told, kind].filter(Boolean).join("\n\n");
}

function hover(document: Document, position: Position): string | null {
  const { text } = document;
  const { forms, atom } = symbolAt(text, new Lines(text).offset(position));
  if (!atom) return null;
  const { name, package: of } = nameOf(atom);
  if (of === "KEYWORD") return null;
  const own = definitions(text, forms).filter((d) => d.name === name);
  if (own.length > 0) return own.map(describe).join("\n\n---\n\n");
  const known = (byName.get(name) ?? []).filter((w) =>
    of ? w.package === of || of === "CL" : w.package === "COMMON-LISP",
  );
  return known.length > 0 ? known.map(describeWord).join("\n\n---\n\n") : null;
}

const KIND: Record<string, number> = {
  function: 3,
  "generic function": 3,
  accessor: 5,
  variable: 6,
  constant: 21,
  macro: 14,
  "special operator": 14,
  class: 7,
  structure: 22,
  condition: 7,
  type: 25,
};

function completion(document: Document, position: Position): CompletionItem[] {
  const { text } = document;
  const offset = new Lines(text).offset(position);
  const { forms, form } = symbolAt(text, offset);
  const items = new Map<string, CompletionItem>();
  if (form)
    for (const { text: label } of locals(form, offset))
      items.set(label, { label, kind: KIND["variable"] as number, detail: "local" });
  for (const own of definitions(text, forms)) {
    const label = own.signature.replace(/^\(([^\s)]+)[\s\S]*/, "$1");
    if (!items.has(label))
      items.set(label, {
        label,
        kind: KIND[own.kind] ?? 6,
        detail: own.signature === label ? own.kind : own.signature,
        ...(own.documentation ? { documentation: own.documentation } : {}),
      });
  }
  for (const word of words) {
    const label = written(word);
    if (!items.has(label))
      items.set(label, {
        label,
        kind: KIND[word.kind] ?? 6,
        detail: isCalled(word) ? signature(word) : word.kind,
        ...(word.documentation ? { documentation: word.documentation } : {}),
      });
  }
  return [...items.values()];
}

/** The texts of the open documents: a request by method names one by its URI only. */
const texts = new Map<string, string>();

function definition(params: unknown) {
  const { textDocument, position } = params as {
    textDocument: { uri: string };
    position: Position;
  };
  const text = texts.get(textDocument.uri);
  if (text === undefined) return null;
  const lines = new Lines(text);
  const offset = lines.offset(position);
  const { forms, form, atom } = symbolAt(text, offset);
  if (!atom) return null;
  const { name } = nameOf(atom);
  const local = form && locals(form, offset).findLast((l) => nameOf(l).name === name);
  const target = local ?? definitions(text, forms).find((d) => d.name === name)?.atom;
  return target ? { uri: textDocument.uri, range: lines.range(target) } : null;
}

serve({
  name: "common-lisp",
  capabilities: {
    completionProvider: { triggerCharacters: ["-", "*", ":"] },
    definitionProvider: true,
  },
  diagnose(document) {
    texts.set(document.uri, document.text);
    return diagnose(document);
  },
  hover,
  completion,
  requests: { "textDocument/definition": definition },
});
