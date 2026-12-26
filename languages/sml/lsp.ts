/**
 * The language worker of the Standard ML package: diagnostics, hover,
 * completion and definitions from SOSML (sosml.js, loaded as a script), which reads the
 * program one declaration at a time and only checks it, never runs it
 * (analyse.ts). A worker of its own, so that a program that never ends costs
 * a restart of the run worker and not of the editor's diagnostics. A classic
 * worker (a module worker made from a blob: URL does not start in Chromium
 * inside the frame's opaque origin).
 *
 * Hover shows the type of the identifier under the cursor as the toplevel
 * would print it. SOSML keeps types only for what a declaration binds at the
 * top level, so a parameter or a `let`-bound name has no hover, and one that
 * shares its name with a top-level binding shows that binding's type.
 * A definition is where the last declaration before the use binds the name; one
 * that the declaration around the use binds inside it too has none (scope.ts).
 * Completion offers the names in scope after the last declaration that
 * checked: the Basis library's, the program's own, the structures, and after
 * `Name.` that structure's members.
 */
import { offsetAt, positionAt } from "@paidia/protocol";
import { type CompletionItem, type TextDocument, type Position, serve } from "@paidia/worker";
import { type Analysis, analyse, type Span } from "./analyse.ts";
import { diagnosticsOf } from "./diagnostics.ts";
import { KEYWORDS, type Token } from "./lex.ts";
import { describeType, describeValue, exceptionText, printType } from "./print.ts";
import { bindsInside } from "./scope.ts";
import type { Interpreter, State, StaticBasis } from "./sosml.ts";
import { CONSTRUCTOR, EXCEPTION } from "./sosml.ts";

importScripts("sosml.js");
const I = (globalThis as unknown as { Interpreter: Interpreter }).Interpreter;

/** The latest analysis of each open document, for hover and completion after the diagnostics. */
const analyses = new Map<string, { text: string; analysis: Analysis }>();

function analysisOf(document: TextDocument): Analysis {
  const known = analyses.get(document.uri);
  if (known?.text === document.text) return known.analysis;
  const analysis = analyse(I, document.text, { evaluate: false });
  analyses.set(document.uri, { text: document.text, analysis });
  return analysis;
}

/** LSP's CompletionItemKind. */
const KIND = { function: 3, variable: 6, module: 9, enumMember: 20, struct: 22, keyword: 14 };

function tokenAt(tokens: Token[], offset: number): Token | undefined {
  return (
    tokens.find((t) => t.start <= offset && offset < t.end) ??
    tokens.find((t) => t.start <= offset && offset === t.end)
  );
}

/** The structure `path` names (`["Int"]`, `["A", "B"]`) in `state`. */
function structureAt(state: State, path: string[]): StaticBasis | undefined {
  let basis = state.getStaticStructure(path[0] ?? "");
  for (const name of path.slice(1)) basis = basis?.getStructure(name);
  return basis;
}

/** The text of hover for the name `text` (a long identifier perhaps), or null. */
function hoverText(state: State, text: string): string | null {
  const long = /^((?:[A-Za-z][\w']*\.)+)(.+)$/.exec(text);
  if (long) {
    const path = (long[1] ?? "").slice(0, -1).split(".");
    const name = long[2] ?? "";
    const structure = structureAt(state, path);
    const entry = structure?.valueEnvironment[name];
    if (entry) {
      const type = printType(entry[0]);
      if (entry[1] === EXCEPTION) return exceptionText(text, type);
      return `${entry[1] === CONSTRUCTOR ? "con" : "val"} ${text} : ${type}`;
    }
    const inner = structure?.getStructure(name);
    return inner ? `structure ${text}` : null;
  }
  return (
    describeValue(state, text) ??
    describeType(state, text) ??
    (state.getStaticStructure(text) ? `structure ${text}` : null)
  );
}

function hover(document: TextDocument, position: Position): string | null {
  const analysis = analysisOf(document);
  const offset = offsetAt(document.text, position);
  const token = tokenAt(analysis.tokens, offset);
  if (!token || (token.kind !== "id" && token.kind !== "longid")) return null;
  const step = analysis.steps.find((s) => s.start <= token.start && token.start < s.end);
  // The declaration's own bindings are in scope inside it (recursion), and
  // what it binds is what its names show; the rest is from before it.
  const states = step ? [step.after, step.before] : [analysis.state];
  for (const state of states) {
    const text = hoverText(state, token.text);
    if (text !== null) return `\`\`\`sml\n${text}\n\`\`\``;
  }
  return null;
}

/** What stands before a name that a declaration binds, a constructor aside. */
const BINDERS = new Set("val rec fun and datatype type abstype exception structure op".split(" "));

/** Where the program binds the name at `position` at its top level: the last time before its use. */
function definition(document: TextDocument, position: Position) {
  const { steps, tokens } = analysisOf(document);
  const token = tokenAt(tokens, offsetAt(document.text, position));
  if (token?.kind !== "id" || tokens[tokens.indexOf(token) - 1]?.text === "#") return null;
  /** The places of the name in a declaration, those that bind it first. */
  const named = ({ start, end }: Span) =>
    tokens
      .map((t, i) => ({ ...t, binds: BINDERS.has(tokens[i - 1]?.text ?? "") }))
      .filter((t) => start <= t.start && t.end <= end && t.text === token.text)
      .sort((a, b) => Number(b.binds) - Number(a.binds));
  const step = steps.findLast((step) => {
    if (step.start > token.start) return false;
    const { valueEnvironment, typeEnvironment, structureEnvironment } = step.after.getStaticChanges(
      step.before.id + 1,
    );
    const isBound = [valueEnvironment, typeEnvironment, structureEnvironment].some((names) =>
      Object.hasOwn(names, token.text),
    );
    // In `val n = n + 1` the second is the `n` of before.
    const isPlain = /^val\s+(?!rec\b)/.test(document.text.slice(step.start, step.end));
    const isOlder = isPlain && token.start < step.end && named(step)[0]?.start !== token.start;
    return isBound && !isOlder;
  });
  if (step === undefined) return null;
  const status = step.after.getStaticChanges(step.before.id + 1).valueEnvironment[token.text]?.[1];
  // After the first mistake nothing is read: all that is left is around the use.
  const around = steps.find((s) => s.start <= token.start && token.start < s.end) ?? {
    start: steps.at(-1)?.end ?? 0,
    end: document.text.length,
  };
  // A pattern does not bind a constructor: it uses it.
  if (status !== CONSTRUCTOR && status !== EXCEPTION) {
    const inside = tokens.filter((t) => around.start <= t.start && t.end <= around.end);
    if (bindsInside(inside, token.text, around === step)) return null;
  }
  const { start, end } = named(step)[0] ?? step;
  return {
    uri: document.uri,
    range: { start: positionAt(document.text, start), end: positionAt(document.text, end) },
  };
}

/** The completion items for the names `basis` itself binds. */
function itemsOf(basis: StaticBasis): CompletionItem[] {
  return [
    ...Object.entries(basis.valueEnvironment).flatMap(([label, entry]): CompletionItem[] => {
      if (!entry) return [];
      const type = printType(entry[0]);
      const kind =
        entry[1] === CONSTRUCTOR || entry[1] === EXCEPTION
          ? KIND.enumMember
          : type.includes("->")
            ? KIND.function
            : KIND.variable;
      return [{ label, kind, detail: type }];
    }),
    ...Object.keys(basis.structureEnvironment).map((label) => ({
      label,
      kind: KIND.module,
      detail: "structure",
    })),
    ...Object.keys(basis.typeEnvironment).map((label) => ({
      label,
      kind: KIND.struct,
      detail: "type",
    })),
  ];
}

/** Every name visible in `state`: the state's own changes and its ancestors', the newest first. */
function inScope(state: State): CompletionItem[] {
  const items = new Map<string, CompletionItem>();
  for (let s: State | undefined = state; s; s = s.parent)
    for (const item of itemsOf(s.staticBasis))
      if (!items.has(item.label) && !item.label.startsWith("__")) items.set(item.label, item);
  return [...items.values()];
}

function completion(document: TextDocument, position: Position): CompletionItem[] {
  const analysis = analysisOf(document);
  const offset = offsetAt(document.text, position);
  const before = document.text.slice(0, offset);
  const match = /((?:[A-Za-z][\w']*\.)*)[\w']*$/.exec(before);
  const qualifier = match?.[1] ?? "";
  if (qualifier !== "") {
    const structure = structureAt(analysis.state, qualifier.slice(0, -1).split("."));
    return structure ? itemsOf(structure) : [];
  }
  return [
    ...inScope(analysis.state),
    ...KEYWORDS.map((label) => ({ label, kind: KIND.keyword, detail: "keyword" })),
  ];
}

serve({
  name: "sosml",
  version: I.Version.VERSION,
  capabilities: { completionProvider: { triggerCharacters: ["."] } },
  diagnose: (document) => diagnosticsOf(analysisOf(document), document.text),
  hover,
  completion,
  requests: {
    "textDocument/definition": ({ position }, _, document) => definition(document, position),
  },
});
