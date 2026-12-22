/** Hover and completion: the program's procedures and variables, and jslogo's guide (guide.ts). */
import type { CompletionItem } from "@paidia/worker";
import type { Reference } from "./guide.ts";
import { type Token, tokenize } from "./tokens.ts";

/** A procedure of the program. */
export interface Procedure {
  /** As its TO names it. */
  name: Token;
  /** The line of its TO, without what follows on it: `to square :length`. */
  signature: string;
}

/** The procedures that a text defines at its top level, the first of each name. */
export function procedures(text: string): Map<string, Procedure> {
  const { tokens } = tokenize(text);
  const found = new Map<string, Procedure>();
  tokens.forEach((token, i) => {
    const name = tokens[i + 1];
    if (token.kind !== "word" || token.text.toLowerCase() !== "to" || name?.kind !== "word") return;
    let last = i + 1;
    // Its inputs: `:length`, and optional ones, `[:sign 1]` and `[:rest]`.
    while (/^(?::|\[\s*:)/.test(tokens[last + 1]?.text ?? "")) last++;
    const key = name.text.toLowerCase();
    if (!found.has(key))
      found.set(key, { name, signature: text.slice(token.start, tokens[last]?.end) });
  });
  return found;
}

/** The variables a text names, as it writes them: `:length`. */
export function variables(text: string): string[] {
  const names = new Map<string, string>();
  for (const [name] of text.matchAll(/:[^\s[\](){}+\-*/%^=<>;]+/g))
    if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  return [...names.values()];
}

const fenced = (...lines: string[]) => `\`\`\`logo\n${lines.join("\n")}\n\`\`\``;

export function hover(word: string, text: string, reference: Reference): string | null {
  const name = word.toLowerCase();
  const own = procedures(text).get(name);
  if (own) {
    const line = text.slice(0, own.name.start).split("\n").length;
    return `${fenced(own.signature)}\n\nDefined on line ${line}.`;
  }
  const entry = Object.hasOwn(reference, name) ? reference[name] : undefined;
  if (!entry) return null;
  return [
    fenced(...entry.forms),
    entry.description,
    ...(entry.examples.length > 0 ? [fenced(...entry.examples)] : []),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

/** The completion item kinds of LSP. */
const FUNCTION = 3;
const VARIABLE = 6;
const KEYWORD = 14;

export function completion(
  text: string,
  names: readonly string[],
  reference: Reference,
  range: NonNullable<CompletionItem["textEdit"]>["range"],
): CompletionItem[] {
  const own = procedures(text);
  const item = (label: string, kind: number, more: Partial<CompletionItem>): CompletionItem => ({
    label,
    kind,
    textEdit: { range, newText: label },
    ...more,
  });
  return [
    ...variables(text).map((v) => item(v, VARIABLE, { sortText: `0${v}` })),
    ...[...own.values()].map(({ name, signature }) =>
      item(name.text, FUNCTION, { detail: signature, sortText: `0${name.text}` }),
    ),
    ...names
      .filter((n) => !own.has(n.toLowerCase()))
      .map((n) => {
        const entry = Object.hasOwn(reference, n) ? reference[n] : undefined;
        return item(n, n === "to" ? KEYWORD : FUNCTION, {
          sortText: `1${n}`,
          ...(entry ? { detail: entry.forms.join("  "), documentation: entry.description } : {}),
        });
      }),
    item("end", KEYWORD, { detail: "ends a procedure", sortText: "1end" }),
  ];
}
