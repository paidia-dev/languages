/**
 * Hover, completion and definitions: the document's own names (engine/src/editor.rs) before
 * egglog's (`reference.json`, written by reference.ts from egglog's source).
 */
import type { CompletionItem, Position } from "@paidia/worker";
import type { Declared } from "./engine.ts";

export interface Reference {
  /** What a command, action or schedule does, as Markdown. */
  commands: Record<string, string>;
  /** The types of a primitive. */
  primitives: Record<string, string[]>;
  options: string[];
}

export interface Token {
  text: string;
  /** Its first and last character on the line. */
  start: number;
  end: number;
  /** Whether it is the first in its parentheses. */
  head: boolean;
}

/** The name at a place, or the one that ends there; none in a comment or a string. */
export function tokenAt(text: string, position: Position): Token | null {
  const line = text.split("\n")[position.line] ?? "";
  for (const found of line.matchAll(/;.*|"(?:[^"\\]|\\.)*"?|[^\s;()"]+/g)) {
    const start = found.index;
    const end = start + found[0].length;
    if (position.character < start) return null;
    if (position.character > end) continue;
    if (/^[;"]/.test(found[0])) return null;
    return { text: found[0], start, end, head: /\(\s*$/.test(line.slice(0, start)) };
  }
  return null;
}

/** The first lines of a long declaration. */
function shortened(form: string): string {
  const lines = form.split("\n");
  return lines.length <= 12 ? form : [...lines.slice(0, 11), "  ; …"].join("\n");
}

const code = (text: string) => `\`\`\`egglog\n${text}\n\`\`\``;

export function hover(token: Token, names: Declared[], reference: Reference): string | null {
  const own = names.find((n) => n.name === token.text);
  if (own) {
    // A constructor's type says all that its variant does; another form says more.
    if (own.kind === "constructor" && own.signature) return code(own.signature);
    return [own.signature, shortened(own.form)]
      .filter((t) => t !== null)
      .map(code)
      .join("\n\n");
  }
  if (Object.hasOwn(reference.commands, token.text)) {
    return reference.commands[token.text] ?? null;
  }
  const types = Object.hasOwn(reference.primitives, token.text)
    ? reference.primitives[token.text]
    : undefined;
  if (!types) return null;
  const partial = types.some((t) => t.includes("-?>"))
    ? "\n\n`-?>`: for some arguments there is no value. In a rule's facts it then does not match."
    : "";
  return code(types.join("\n")) + partial;
}

/** The completion item kinds of LSP. */
const KINDS: Record<string, number> = {
  constructor: 4,
  function: 3,
  relation: 3,
  primitive: 3,
  sort: 7,
  global: 6,
  ruleset: 9,
  scheduler: 9,
};
const KEYWORD = 14;
const OPERATOR = 24;

/** What can stand in a list's first place. */
const CALLED = new Set(["constructor", "function", "relation", "primitive"]);

export function completion(
  token: Token,
  line: number,
  names: Declared[],
  reference: Reference,
): CompletionItem[] {
  const range = {
    start: { line, character: token.start },
    end: { line, character: token.end },
  };
  const item = (label: string, kind: number, rest: Partial<CompletionItem>): CompletionItem => ({
    label,
    kind,
    ...rest,
    textEdit: { range, newText: label },
  });
  const options = token.text.startsWith(":");
  if (options) return reference.options.map((o) => item(o, OPERATOR, {}));

  const items: CompletionItem[] = [];
  const seen = new Set<string>();
  for (const { name, kind, signature, form } of names) {
    // A name being typed declares itself.
    if (seen.has(name) || CALLED.has(kind) !== token.head) continue;
    seen.add(name);
    items.push(
      item(name, KINDS[kind] ?? 1, {
        detail: signature ?? form.split("\n", 1)[0] ?? form,
        sortText: `0${name}`,
      }),
    );
  }
  if (!token.head) return items;
  for (const [name, doc] of Object.entries(reference.commands)) {
    items.push(
      item(name, KEYWORD, {
        documentation: { kind: "markdown", value: doc },
        sortText: `1${name}`,
      }),
    );
  }
  for (const [name, types] of Object.entries(reference.primitives)) {
    if (seen.has(name)) continue;
    items.push(
      item(name, KINDS["primitive"] ?? 3, { detail: types.join("  "), sortText: `2${name}` }),
    );
  }
  return items;
}
