/**
 * What the editor knows of a script: Z3 reads every command in a context that solves nothing, so
 * syntax and sort errors are Z3's own; each name the script declares is looked up in that context
 * after its command, so its sort is Z3's too.
 */
import type { Diagnostic } from "@paidia/worker";
import { type Builtin, type Context, type Declared, Ended, type Engine } from "./engine.ts";
import { placeOf, wording } from "./messages.ts";
import {
  type Atom,
  type List,
  lineStarts,
  type Node,
  namedTerms,
  type Piece,
  rangeOf,
  read,
  type Span,
} from "./reader.ts";

/** How long Z3 may read one command. */
const READ_MS = 2000;

/** A name the script declares, at its place. */
export interface Declaration {
  atom: Atom;
  declared: Declared;
  /** What to show of it: SMT-LIB. */
  signature: string;
}

export interface Analysis {
  diagnostics: Diagnostic[];
  /** In the script's order. */
  declarations: Declaration[];
  builtins: Builtin[];
}

/**
 * Commands that compute even where nothing is solved, or that write their answer: the editor
 * leaves them alone. Their names are in Z3's `help`.
 */
const NOT_READ =
  /^(apply|check-sat-using|dbg-.*|display|elim.*|eval|eufi|euf-project|get-assignment|get-consequences|help.*|include|labels|mbi|mbp|poly.*|query|simplify)$/;

const NEEDS = {
  "get-unsat-core": ["core", ":produce-unsat-cores"],
  "get-unsat-assumptions": ["assumptions", ":produce-unsat-assumptions"],
  "get-proof": ["proof", ":produce-proofs"],
} as const;

const list = (node: Node | undefined): List | undefined =>
  node?.type === "list" ? node : undefined;
const symbol = (node: Node | undefined): Atom | undefined =>
  node?.type === "symbol" ? node : undefined;
const present = <T>(items: (T | undefined)[]): T[] => items.filter((i) => i !== undefined);

/** The constructors and selectors of a datatype's body, `((c (s S) ...) ...)`, perhaps in a `par`. */
function constructorNames(body: Node | undefined): Atom[] {
  let own = list(body);
  while (symbol(own?.items[0])?.text === "par") own = list(own?.items[2]);
  return (own?.items ?? []).flatMap((c) => {
    const [name, ...selectors] = list(c)?.items ?? [c];
    return present([symbol(name), ...selectors.map((s) => symbol(list(s)?.items[0]))]);
  });
}

/** The names a command declares, at their places. */
export function declaredNames(piece: Piece): Atom[] {
  const items = piece.node?.items ?? [];
  const firsts = (node: Node | undefined) =>
    present((list(node)?.items ?? []).map((i) => symbol(list(i)?.items[0])));
  switch (piece.name) {
    case "declare-datatype":
      return present([symbol(items[1]), ...constructorNames(items[2])]);
    case "declare-datatypes":
      return [...firsts(items[1]), ...(list(items[2])?.items ?? []).flatMap(constructorNames)];
    case "define-funs-rec":
      return firsts(items[1]);
    default:
      return /^(declare|define)-/.test(piece.name)
        ? present([symbol(items[1])])
        : namedTerms(piece.node).map(({ name }) => name);
  }
}

const quoted = (name: string) => (/^[^\s()";|]+$/.test(name) ? name : `|${name}|`);

/** A definition longer than this is shown without its body. */
const SHORT = 100;

/**
 * What a declaration says, in SMT-LIB: a datatype and a definition as the script writes them, any
 * other name with the sort Z3 gives it.
 */
function signature(text: string, piece: Piece, declared: Declared): string {
  const name = quoted(declared.name);
  const own = text.slice(piece.start, piece.end);
  if (/^declare-datatype|^define-sort$/.test(piece.name) && declared.kind === "sort")
    return own.length > 10 * SHORT ? `(declare-sort ${name} ${declared.arity})` : own;
  if (declared.kind === "sort") return `(declare-sort ${name} ${declared.arity})`;
  const items = piece.node?.items ?? [];
  const body = items.at(-1);
  if (/^define-(fun|fun-rec|const)$/.test(piece.name) && body && items.length > 3)
    return own.length <= SHORT ? own : `${text.slice(piece.start, body.start).trimEnd()} …)`;
  return declared.domain === ""
    ? `(declare-const ${name} ${declared.range})`
    : `(declare-fun ${name} (${declared.domain}) ${declared.range})`;
}

/** Reads the whole script with Z3, solving nothing. */
export function analyse(engine: Engine, text: string): Analysis {
  const starts = lineStarts(text);
  const analysis: Analysis = { diagnostics: [], declarations: [], builtins: [] };
  const report = (span: Span, message: string, severity: 1 | 2) =>
    analysis.diagnostics.push({
      range: rangeOf(starts, span),
      severity,
      source: "z3",
      message,
    });

  const readPiece = (context: Context, piece: Piece): void => {
    const began = performance.now();
    const { messages } = context.evaluate(text.slice(piece.start, piece.end), READ_MS);
    const elapsed = performance.now() - began;
    for (const { severity, text: message, place } of messages) {
      // Nothing was solved, so there is no model, core or proof to ask for.
      if (/ (is|are) not available$/.test(message)) continue;
      report(placeOf(text, piece, place), wording(message, elapsed, READ_MS), severity);
    }
    const need = NEEDS[piece.name as keyof typeof NEEDS];
    if (need && !context.enabled(need[0]))
      report(piece, `this needs (set-option ${need[1]} true) at the start of the script`, 2);
    // A command Z3 refused declares nothing.
    if (messages.some((m) => m.severity === 1)) return;
    for (const atom of declaredNames(piece)) {
      const declared = context.declared(atom.text).at(-1);
      if (declared)
        analysis.declarations.push({
          atom,
          declared,
          signature: signature(text, piece, declared),
        });
    }
  };

  let last: Span = { start: 0, end: text.length };
  let context: Context | undefined;
  try {
    context = engine.open("check");
    for (const piece of read(text)) {
      if (NOT_READ.test(piece.name)) continue;
      last = piece;
      readPiece(context, piece);
      if (piece.name === "exit") break;
    }
    analysis.builtins = context.builtins();
  } catch (error) {
    // The script may be right: say why the editor shows nothing more.
    if (error instanceof Ended) report(last, error.message, 1);
    else report(last, `the editor cannot check this script: ${String(error)}`, 2);
  } finally {
    context?.close();
  }
  return analysis;
}

/** The declaration a name at `offset` refers to: the last one before it, else the first. */
export function declarationOf(
  { declarations }: Analysis,
  name: string,
  offset: number,
): Declaration | undefined {
  const own = declarations.filter((d) => d.atom.text === name);
  return own.filter((d) => d.atom.start <= offset).at(-1) ?? own[0];
}

/** A variable of a quantifier, a `let` or a definition, with what binds it. */
export interface Binding {
  atom: Atom;
  /** `(x Int)` or `(x (+ a b))`, the source. */
  text: string;
  binder: string;
}

/** The variables in force at `offset`, the innermost first. */
export function bindingsAt(text: string, pieces: Piece[], offset: number): Binding[] {
  /** Those of each list around `offset`, the outermost first. */
  const found: Binding[][] = [];
  const pairs = (node: Node | undefined, binder: string) =>
    found.push(
      (list(node)?.items ?? []).flatMap((pair) => {
        const atom = symbol(list(pair)?.items[0]);
        return atom ? [{ atom, text: text.slice(pair.start, pair.end), binder }] : [];
      }),
    );
  const isAround = (node: Node | undefined): node is List =>
    node?.type === "list" && node.start <= offset && offset <= node.end;
  const rest = pieces.map((piece) => piece.node).filter(isAround);
  for (let inside = rest.pop(); inside; inside = rest.pop()) {
    const head = symbol(inside.items[0])?.text ?? "";
    if (/^(forall|exists|lambda|let)$/.test(head)) pairs(inside.items[1], head);
    else if (/^define-fun(-rec)?$/.test(head)) pairs(inside.items[2], head);
    // Two, where `offset` is between them.
    rest.push(...inside.items.filter(isAround));
  }
  return found.reverse().flat();
}
