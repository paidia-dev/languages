/**
 * What both workers do with a program's forms beyond reading them: which
 * names it defines, and how to make an interpreter know its macros and
 * imports without running anything else of it (`prepare`).
 */
import type { Chibi } from "./chibi.ts";
import { type Atom, atoms, type Datum, type List, marks } from "./reader.ts";
import { importHint, isSyntax } from "./standard.ts";

/** The head symbol of a form such as `(define ...)`, if it has one. */
export function headOf(form: Datum): string | undefined {
  if (form.type !== "list" || form.open !== "(") return undefined;
  const [head] = form.items;
  return head?.type === "atom" ? head.text : undefined;
}

/** Forms with no effect beyond binding a macro, a record type or a library: safe to evaluate to learn their names. */
const DECLARATIONS = new Set(["import", "define-syntax", "define-record-type"]);

export const isDeclaration = (form: Datum): boolean => DECLARATIONS.has(headOf(form) ?? "");

const MACRO_BINDERS = new Set(["define-syntax", "let-syntax", "letrec-syntax"]);

/** Whether a form binds a macro (`define-syntax`, `let-syntax`, `letrec-syntax`), at any depth. */
function bindsMacro(form: Datum): boolean {
  if (form.type === "quoted") return form.datum !== undefined && bindsMacro(form.datum);
  if (form.type !== "list") return false;
  return MACRO_BINDERS.has(headOf(form) ?? "") || form.items.some(bindsMacro);
}

/** `(define-syntax name (syntax-rules ...))`: binds a macro and runs nothing of the program. */
export function isRulesDefinition(form: Datum): boolean {
  if (form.type !== "list" || headOf(form) !== "define-syntax") return false;
  const spec = form.items[2];
  return spec?.type === "list" && spec.open === "(" && headOf(spec) === "syntax-rules";
}

/** The names `define-syntax` binds in a form, at any depth. */
function macroNames(form: Datum, into: Set<string>): void {
  if (form.type === "quoted") {
    if (form.datum) macroNames(form.datum, into);
  } else if (form.type === "list") {
    const name = form.items[1];
    if (headOf(form) === "define-syntax" && name?.type === "atom") into.add(name.text);
    for (const item of form.items) macroNames(item, into);
  }
}

function formals(datum: Datum | undefined, into: Atom[]): void {
  if (datum === undefined) return;
  if (datum.type === "atom") into.push(datum);
  else if (datum.type === "list") for (const item of datum.items) formals(item, into);
}

/** A name a top-level form binds, and for a procedure the pattern that defines it, `(name . formals)`. */
export interface Definition {
  atom: Atom;
  pattern?: List;
}

/**
 * What a top-level form binds with `define`, `define-values` or miniKanren's `defrel`, `begin`
 * included.
 */
export function definitions(form: Datum): Definition[] {
  const found: Definition[] = [];
  const visit = (f: Datum) => {
    const head = headOf(f);
    const items = (f as List).items;
    if (head === "begin") {
      for (const item of items.slice(1)) visit(item);
    } else if (head === "define" || head === "defrel") {
      // (define name ...), (define (name . formals) ...), (define ((name a) b) ...)
      const pattern = items[1]?.type === "list" ? items[1] : undefined;
      let target = items[1];
      while (target?.type === "list") target = target.items[0];
      if (target?.type === "atom") found.push({ atom: target, ...(pattern ? { pattern } : {}) });
    } else if (head === "define-values") {
      const atoms: Atom[] = [];
      formals(items[1], atoms);
      for (const atom of atoms) if (atom.text !== ".") found.push({ atom });
    }
  };
  visit(form);
  return found;
}

/**
 * What a program begins with if that is an `import`, else nothing: the request `r` of the driver
 * takes it. Such a program has only what it imports, as Chibi runs a file; any other has R7RS.
 */
export function firstImport(text: string, forms: readonly Datum[]): string {
  const [first] = forms;
  return first && headOf(first) === "import" ? text.slice(first.start, first.end) : "";
}

/** The first atom of each list in a form. */
function* heads(form: Datum): Generator<string> {
  if (form.type !== "list") return;
  const [head] = form.items;
  if (head?.type === "atom") yield head.text;
  for (const item of form.items) yield* heads(item);
}

/**
 * The import that `form` lacks, where that is why it failed with `error` in `chibi`: of the
 * variable that is undefined, or else of a keyword, as Chibi takes `(lambda () 1)` and `'(1 2)`
 * for calls where nothing defines `lambda` and `quote`.
 */
export function missingImport(
  chibi: Chibi,
  error: string,
  form: Datum,
  text: string,
): string | undefined {
  const unbound = (source: string) => (chibi.over ? [] : chibi.call("a", source).unbound);
  const variable = /^undefined variable: (\S+)$/.exec(error)?.[1];
  // A form that cannot be analysed is asked for name by name.
  const names =
    unbound(text.slice(form.start, form.end)) ??
    [...heads(form), ...[...marks(form)].map(({ name }) => name)].filter(
      (name) => isSyntax(name) && unbound(name)?.includes(name),
    );
  const name = names.find((n) => n === variable && importHint(n)) ?? names.find(isSyntax);
  return name && importHint(name);
}

const LETS = new Set(
  "let let* letrec letrec* let-values let*-values do let-syntax letrec-syntax".split(" "),
);
/** Forms of clauses, each with a pattern before what it is for. */
const CLAUSES = new Set(["case-lambda", "syntax-rules", "match"]);

/** The names that a form binds for what stands in it. */
function boundIn(form: List): Atom[] {
  const head = headOf(form) ?? "";
  const [, second, third] = form.items;
  const found: Atom[] = [];
  if (/^(?:lambda|fresh|run\*|receive)$/.test(head)) formals(second, found);
  else if (head === "run") formals(third, found);
  else if (head === "define" || head === "defrel") {
    // (define ((name a) b) ...): all but the name.
    for (let of = second; of?.type === "list"; of = of.items[0])
      for (const item of of.items.slice(1)) formals(item, found);
  } else if (LETS.has(head)) {
    const isNamed = second?.type === "atom";
    if (isNamed) found.push(second);
    const bindings = isNamed ? third : second;
    if (bindings?.type === "list")
      for (const one of bindings.items) if (one.type === "list") formals(one.items[0], found);
  } else if (head === "guard" && second?.type === "list") formals(second.items[0], found);
  else if (CLAUSES.has(head))
    for (const clause of form.items.slice(1))
      if (clause.type === "list") formals(clause.items[0], found);
  // What a body defines; `begin` hands it on to what is around it.
  if (head !== "begin")
    for (const item of form.items) for (const { atom } of definitions(item)) found.push(atom);
  return found;
}

/** Whether a form around `offset` binds `name` for what stands in it: a parameter, a `let`, a body. */
export function isBoundAround(form: Datum | undefined, name: string, offset: number): boolean {
  if (!form || offset < form.start || offset > form.end) return false;
  if (form.type === "quoted") return isBoundAround(form.datum, name, offset);
  if (form.type !== "list") return false;
  return (
    boundIn(form).some((atom) => atom.text === name) ||
    form.items.some((item) => isBoundAround(item, name, offset))
  );
}

/** What an interpreter was told about a program, form by form. */
export interface Prepared {
  /** For each form that failed, the interpreter's message. */
  errors: Map<Datum, string>;
  /** For each other form that is not a declaration, the global names it uses that nothing defines. Forms left alone (see `prepare`) are in neither map. */
  unbound: Map<Datum, string[]>;
}

/**
 * Makes `chibi` a fresh program environment that knows `forms`: every
 * definition is declared as a placeholder (so that a use before the
 * definition is not unbound), then each declaration (import, macro, record
 * type) is evaluated, and each other form is expanded and analysed, not run.
 *
 * Left alone, with no diagnostics: a form that is not closed, and what would
 * expand one of the program's own macros. Chibi cannot be interrupted, and a
 * macro can expand forever (`(define-syntax f (syntax-rules () ((_) (f))))`),
 * or be a procedure (`er-macro-transformer`) that runs the program's code
 * while the reader types. So a `define-syntax` is evaluated only if its
 * transformer is `syntax-rules` (that defines the macro and expands nothing),
 * and a form that binds a macro of its own (`let-syntax`) or mentions a
 * macro the program defines is not analysed. A form can end the interpreter
 * (`(define-record-type (a (exit)) …)`): then nothing is known of those after it.
 */
export function prepare(chibi: Chibi, text: string, forms: readonly Datum[]): Prepared {
  const errors = new Map<Datum, string>();
  const unbound = new Map<Datum, string[]>();
  chibi.call("r", firstImport(text, forms));
  const names = new Set<string>();
  const macros = new Set<string>();
  for (const form of forms) {
    for (const { atom } of definitions(form)) names.add(atom.text);
    macroNames(form, macros);
  }
  chibi.call("d", [...names].join("\n"));
  for (const form of forms) {
    if (chibi.over) break;
    if (form.type === "list" && !form.closed) continue;
    const source = text.slice(form.start, form.end);
    if (headOf(form) === "define-syntax") {
      if (!isRulesDefinition(form)) continue;
    } else if (
      bindsMacro(form) ||
      (macros.size > 0 && [...atoms(form)].some(({ atom }) => macros.has(atom.text)))
    ) {
      continue;
    }
    if (isDeclaration(form)) {
      const answer = chibi.eval("main.scm", 1, source);
      if (answer.error !== undefined) errors.set(form, answer.error);
    } else {
      const answer = chibi.call("a", source);
      if (answer.error !== undefined) errors.set(form, answer.error);
      else if (answer.unbound?.length) unbound.set(form, answer.unbound);
    }
  }
  return { errors, unbound };
}
