/**
 * What clang's code completion prints (`-code-completion-at`), read for the editor: completions,
 * the signatures of a call, and the declarations of a name, which a hover shows. A line is
 *
 *   COMPLETION: push_back : [#void#]push_back(<#const_reference x#>) : Adds an element.
 *   OVERLOAD: [#int#]add(<#int a#>, int b)
 *
 * with `[#…#]` for what is not inserted (a type), `<#…#>` for an argument (in a signature: the one
 * the cursor is at) and `{#…#}` for what may be left out.
 */
import type { CompletionItem, Position } from "@paidia/worker";

/** clang's frontend options for a completion at a line and column. */
export const completeAt = (file: string, { line, column }: { line: number; column: number }) => [
  `-code-completion-at=${file}:${line}:${column}`,
  "-code-completion-macros",
  "-code-completion-brief-comments",
];

/** LSP's completion item kinds. */
const KIND = {
  method: 2,
  function: 3,
  field: 5,
  variable: 6,
  class: 7,
  module: 9,
  keyword: 14,
  file: 17,
  constant: 21,
} as const;

interface Candidate {
  name: string;
  /** How it is written and what it is, without clang's marks: "int add(int a, int b)". */
  signature: string;
  comment: string;
  kind: number;
}

const CANDIDATE = /^COMPLETION: (.+?)(?: \(([\w,]+)\))?(?: : (.*))?$/;

/**
 * The text without clang's marks, a result's type set off by a space; and without what says
 * nothing to a caller: the C library's `__restrict` and `_Nonnull`, libc++'s inline namespace.
 */
export function plain(chunks: string): string {
  return chunks
    .replace(/ ?\b(?:__restrict|_Nonnull|_Nullable)\b|\b__2::/g, "")
    .replace(/^\[#(.*?)#\]/, (_, type: string) => (/[*&]$/.test(type) ? type : `${type} `))
    .replace(/\[#|#\]|<#|#>|\{#|#\}/g, "");
}

function candidate(line: string, member: boolean): Candidate | undefined {
  const [, name = "", tags = "", rest = ""] = CANDIDATE.exec(line) ?? [];
  if (name === "" || /Hidden|Inaccessible/.test(tags)) return undefined;
  if (name === "Pattern") return pattern(rest);
  // The comment follows the last closing mark; ` : ` is in no signature.
  const [chunks = "", ...comment] = rest.split(" : ");
  return {
    name,
    signature: plain(chunks),
    comment: comment.join(" : "),
    kind: kindOf(name, chunks, member),
  };
}

/** A statement or an expression to fill in, of which a keyword is offered, or a header's name. */
function pattern(chunks: string): Candidate | undefined {
  const text = chunks.replace(/^\[#.*?#\]/, "");
  const header = /^[\w./+-]+(?=[>"/])/.exec(text)?.[0];
  const name = header ?? /^#?\w+/.exec(text)?.[0];
  if (name === undefined) return undefined;
  return { name, signature: "", comment: "", kind: header ? KIND.file : KIND.keyword };
}

function kindOf(name: string, chunks: string, member: boolean): number {
  if (chunks === "") return /^[A-Z_\d]+$/.test(name) ? KIND.constant : KIND.keyword;
  if (chunks.endsWith("::")) return KIND.module;
  // With a type before it: a function or a variable. Without: a type or a macro.
  if (chunks.startsWith("[#")) {
    if (chunks.includes("(")) return member ? KIND.method : KIND.function;
    return member ? KIND.field : KIND.variable;
  }
  return /^[A-Z_\d]+$/.test(name) ? KIND.constant : KIND.class;
}

/** Every candidate of clang's answer. `member`: the cursor follows `.` or `->`. */
export function candidates(output: string, member: boolean): Candidate[] {
  return output.split("\n").flatMap((line) => candidate(line, member) ?? []);
}

/** The items to offer: a name once, its overloads counted; the library's own names left out. */
export function items(found: Candidate[], prefix: string, member: boolean): CompletionItem[] {
  const byName = new Map<string, { first: Candidate; more: number }>();
  for (const one of found) {
    if (one.name.startsWith("_") && !prefix.startsWith("_")) continue;
    // `<` begins a deduction guide, and ends a template's name for its constructor.
    if (/^(?:operator\b|~)|</.test(one.name) || (member && one.kind === KIND.module)) continue;
    const known = byName.get(one.name);
    if (known) known.more++;
    else byName.set(one.name, { first: one, more: 0 });
  }
  return [...byName.values()].map(({ first: { name, signature, comment, kind }, more }) => ({
    label: name,
    kind,
    ...(signature === "" || signature === name
      ? {}
      : { detail: more > 0 ? `${signature} (+${more} more)` : signature }),
    ...(comment === "" ? {} : { documentation: comment }),
  }));
}

/** The identifier around a place of a line, and what is before it there. */
export function wordAt(line: string, character: number) {
  const start = character - (/[\p{L}\p{N}_]*$/u.exec(line.slice(0, character))?.[0].length ?? 0);
  const word = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(line.slice(start))?.[0] ?? "";
  return { start, word, member: /(?:\.|->)\s*(?:template\s+)?$/.test(line.slice(0, start)) };
}

/** What a hover shows of `word`: its declarations, as clang completes them, and a comment. */
export function declaration(found: Candidate[], word: string, language: string): string | null {
  const own = found.filter((c) => c.name === word && c.kind !== KIND.keyword && c.signature !== "");
  if (own.length === 0) return null;
  const signatures = [...new Set(own.map((c) => c.signature))];
  const more = signatures.length - 5;
  const comment = own.find((c) => c.comment !== "")?.comment;
  return [
    `\`\`\`${language}`,
    ...signatures.slice(0, 5),
    ...(more > 0 ? [`// and ${more} more`] : []),
    "```",
    ...(comment ? [comment] : []),
  ].join("\n");
}

/**
 * The start of the call's argument at a place of the text, where clang is asked for the
 * signatures: after the nearest open parenthesis or its last comma. Undefined outside a call.
 */
export function argumentStart(lines: string[], at: Position): Position | undefined {
  let depth = 0;
  let comma: Position | undefined;
  for (let line = at.line; line >= Math.max(0, at.line - 50); line--) {
    const text = blankText(lines[line] ?? "").slice(0, line === at.line ? at.character : undefined);
    for (let character = text.length; character > 0; character--) {
      const c = text[character - 1] as string;
      if (")]}".includes(c)) depth++;
      else if ("([{".includes(c)) {
        if (depth-- > 0) continue;
        return c === "{" ? undefined : (comma ?? { line, character });
      } else if (depth === 0 && c === ";") return undefined;
      else if (depth === 0 && c === ",") comma ??= { line, character };
    }
  }
  return undefined;
}

/** A line with its strings, characters and comment blanked, each as long as it was. */
const blankText = (line: string) =>
  line.replace(/"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|\/\/.*$/g, (text) => " ".repeat(text.length));

/** LSP's signature help from clang's `OVERLOAD:` lines; null if there is none. */
export function signatures(output: string) {
  const found = output.split("\n").flatMap((line) => {
    const chunks = /^OVERLOAD: (.*)$/.exec(line)?.[1];
    if (chunks === undefined) return [];
    const label = plain(chunks);
    // The arguments: what stands between the outer parentheses, cut at the outer commas.
    const open = chunks.indexOf("(");
    const parameters: { label: string; active: boolean }[] = [];
    let depth = 0;
    let start = open + 1;
    for (let i = open + 1; i < chunks.length; i++) {
      const c = chunks[i] as string;
      const closes = c === ")" && depth === 0;
      if (closes || (c === "," && depth === 0)) {
        const text = chunks.slice(start, i);
        if (plain(text).trim() !== "")
          parameters.push({ label: plain(text).trim(), active: text.includes("<#") });
        start = i + 1;
      }
      if (closes) break;
      if ("(<[".includes(c) && chunks[i + 1] !== "#") depth++;
      else if (")>]".includes(c) && chunks[i - 1] !== "#") depth--;
    }
    const active = parameters.findIndex((p) => p.active);
    return [
      {
        label,
        parameters: parameters.map((p) => ({ label: p.label })),
        ...(active < 0 ? {} : { activeParameter: active }),
      },
    ];
  });
  if (found.length === 0) return null;
  // The first overload that takes the argument the cursor is at.
  const active = Math.max(
    0,
    found.findIndex((s) => "activeParameter" in s),
  );
  return {
    signatures: found,
    activeSignature: active,
    activeParameter: found[active]?.activeParameter ?? 0,
  };
}
