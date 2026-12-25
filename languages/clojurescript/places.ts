/** Places and names in a ClojureScript text: what the editor marks, and what stands at the cursor. */
import type { Diagnostic, Position } from "@paidia/worker";
import { FILE, type Problem, SETUP } from "./engine.ts";
import type { Failure } from "./execute.ts";

/** What ends a name, as Clojure's reader has it. */
const END = /[\s,()[\]{}"\\;@^`~]/;

/** The end of the name that starts at a character, or of the one bracket there. */
function endOf(line: string, start: number): number {
  let end = start;
  while (end < line.length && !END.test(line[end] ?? "")) end++;
  return Math.max(end, Math.min(start + 1, line.length));
}

const SEVERITY = { error: 1, warning: 2, hint: 4 } as const;

/**
 * A problem as a mark in the document, whose first `hidden` lines the reader does not see; none for
 * one that has no place in the reader's lines. Of a list its first name is marked, which says
 * better what is meant than the parenthesis.
 */
export function diagnostic(
  { severity, message, file, line, column }: Problem,
  text: string,
  hidden = 0,
): Diagnostic | null {
  if ((file ?? FILE) !== FILE || (line ?? 1) < 1) return null;
  const at = (line ?? 1) - 1 + hidden;
  const source = text.split("\n")[at] ?? "";
  const start = Math.min((column ?? 1) - 1, source.length);
  const inside = /^\(\s*/.exec(source.slice(start))?.[0].length ?? 0;
  return {
    range: {
      start: { line: at, character: start },
      end: { line: at, character: endOf(source, start + inside) },
    },
    severity: SEVERITY[severity],
    source: "cljs",
    message,
  };
}

/** `main.cljs:3:1`; a line the reader does not see is one of the setup, counted from its start. */
function placed(
  { file, line, column }: { file?: string | null; line?: number | null; column?: number | null },
  hidden: number,
): string {
  if (!line) return line === 0 ? `${SETUP}:${hidden}:${column ?? 1}` : "";
  return line < 0
    ? `${SETUP}:${line + hidden}:${column ?? 1}`
    : `${file ?? FILE}:${line}:${column ?? 1}`;
}

/** A problem whose words name a line, of an unclosed form, as the reader counts it. */
export function ownLines(problem: Problem, hidden: number): Problem {
  const message = problem.message.replace(/(?<=starting at line )-?\d+/, (line) =>
    Number(line) > 0 ? line : `${Number(line) + hidden} of ${SETUP}`,
  );
  return { ...problem, message };
}

/** A problem as a line of text. */
export function told(problem: Problem, hidden: number): string {
  const place = placed(problem, hidden);
  const what = problem.severity === "error" ? "" : "warning: ";
  return `${place === "" ? "" : `${place}: `}${what}${problem.message}\n`;
}

/** An error as text: its place and message, the data of an `ex-info`, the calls it came through, its causes. */
export function report(failure: Failure, hidden: number): string {
  const lines = [told({ severity: "error", ...failure }, hidden).trimEnd()];
  if (failure.data) lines.push(failure.data);
  const calls = failure.calls.map((call) => {
    const place = placed(call, hidden);
    return call.name ? `  at ${call.name} (${place})` : `  at ${place}`;
  });
  // One call is the place itself. Of a deep recursion the ends say most.
  if (calls.length > 12) calls.splice(8, calls.length - 11, "  …");
  if (calls.length > 1) lines.push(...calls);
  for (const cause of failure.causes ?? []) {
    lines.push(`caused by ${told({ severity: "error", ...cause }, hidden).trimEnd()}`);
    if (cause.data) lines.push(cause.data);
  }
  return `${lines.join("\n")}\n`;
}

const TOKENS = /"(?:[^"\\]|\\[\s\S])*"?|;.*|\\(?:\w+|[\s\S])|#?'|#_|[^\s,()[\]{}"\\;@^`~]+|[\s\S]/g;

const offsetOf = (text: string, { line, character }: Position) =>
  text
    .split("\n")
    .slice(0, line)
    .reduce((sum, l) => sum + l.length + 1, 0) + character;

/** The name that ends at or holds a place; none in a string, a comment or a character. */
export function nameAt(
  text: string,
  position: Position,
): { name: string; start: number; end: number } | null {
  const offset = offsetOf(text, position);
  for (const found of text.matchAll(TOKENS)) {
    const start = found.index;
    const end = start + found[0].length;
    if (start > offset) return null;
    if (end < offset || END.test(found[0][0] ?? "") || /^#?'$|^#_$/.test(found[0])) continue;
    const from = position.character - (offset - start);
    return { name: found[0], start: from, end: from + found[0].length };
  }
  return null;
}

/** The forms whose vector holds pairs: a name, or several taken apart, and its value. */
const PAIRS = /^(?:let|loop|for|doseq|dotimes|when-first|with-open|(?:if|when)-(?:let|some))$/;
/** Those whose vector gives no name: a library's names, and vars. */
const NAMELESS = /^(?::.*|binding|with-redefs)$/;

/**
 * The names that the forms around a place bind, up to it: those in the first vector of each list
 * (`fn`, `let`, a method, and what a program's own macros make alike), and of `catch` and `as->`.
 */
export function locals(text: string, position: Position): Set<string> {
  interface Form {
    open: string;
    head: string;
    /** How many items it has, and the last one that is a name. */
    items: number;
    last: string;
    names: Set<string>;
    /** Whether its vector has come. */
    bound: boolean;
    /** Where the names in it go, and whether only every other item is one. */
    into?: Set<string> | undefined;
    pairs: boolean;
  }
  const offset = offsetOf(text, position);
  const around: Form[] = [];
  /** Whether the next item is left out: `#_x`, and the `^x` that says something of a name. */
  let skip = false;
  for (const { 0: token, index } of text.matchAll(TOKENS)) {
    const closes = /^[)\]}]$/.test(token);
    if (index > offset || (closes && index === offset)) break;
    const form = around.at(-1);
    if (token === "#_" || token === "^") skip = true;
    else if (closes) around.pop();
    else if (/^(?:[\s,;@`~]|#?'$|#$)/.test(token)) continue;
    else {
      const skipped = skip;
      skip = false;
      const at = form && !skipped ? form.items++ : -1;
      const into = form?.into && !(form.pairs && at % 2 !== 0) ? form.into : undefined;
      if (/^[([{]$/.test(token)) {
        const next: Form = {
          ...{ open: token, head: "", items: 0, last: "" },
          ...{ names: new Set<string>(), bound: false, into, pairs: false },
        };
        if (form?.open === "(" && token === "[" && !form.bound && !skipped) {
          form.bound = true;
          if (!NAMELESS.test(form.head)) next.into = form.names;
          next.pairs = PAIRS.test(form.head);
        } else if (form?.last === ":let") Object.assign(next, { into: form.into, pairs: true });
        around.push(next);
        continue;
      }
      if (!form || skipped) continue;
      if (at === 0) form.head = token;
      form.last = token;
      into?.add(token);
      if (at === 2 && form.open === "(" && /^(?:catch|as->)$/.test(form.head))
        form.names.add(token);
    }
  }
  const names = new Set(around.flatMap(({ names }) => [...names]));
  for (const name of names) if (/^[&:"\\\d]/.test(name)) names.delete(name);
  return names;
}
