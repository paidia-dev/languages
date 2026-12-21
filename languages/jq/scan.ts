/**
 * The words of a jq filter for the editor: its functions, variables, formats
 * and fields, with what the filter itself defines, and where comments and
 * strings are. Not a parser: jq's own finds what is wrong (engine.ts).
 */
import type { Position, Range } from "@paidia/protocol";

export interface Token {
  /** `$x` is a variable with its `$`, `@csv` a format, `.a` and the key of `{a: 1}` a field. */
  kind: "name" | "variable" | "format" | "field" | "text" | "symbol";
  text: string;
  from: number;
  to: number;
}

export interface Definition {
  kind: "name" | "variable";
  text: string;
  /** `def f(g; $x):`, `as $x` or `label $out`. */
  source: string;
  from: number;
  to: number;
}

export interface Scan {
  tokens: Token[];
  definitions: Definition[];
}

const TOKEN =
  /\$(?:[A-Za-z_]\w*::)*[A-Za-z_]\w*|@[A-Za-z0-9]+|\.[A-Za-z_]\w*|(?:[A-Za-z_]\w*::)*[A-Za-z_]\w*|\.?\d[\d.]*(?:[eE][+-]?\d+)?|\?\/\/=?|\/\/=?|\|=|\.\.|\S/y;

export function scan(source: string): Scan {
  const tokens: Token[] = [];
  /** The brackets open in each string's `\( … )`, the innermost last. */
  const depths: number[] = [];
  let at = 0;

  /** Reads a string from `at` up to its end, or up to a `\(` in it. */
  const string = (from: number) => {
    while (at < source.length) {
      const c = source[at];
      if (c === "\\") {
        at += 2;
        if (source[at - 1] === "(") {
          depths.push(0);
          break;
        }
      } else {
        at++;
        if (c === '"') break;
      }
    }
    at = Math.min(at, source.length);
    tokens.push({ kind: "text", text: source.slice(from, at), from, to: at });
  };

  while (at < source.length) {
    const from = at;
    const c = source.charAt(at);
    if (/\s/.test(c)) {
      at++;
      continue;
    }
    if (c === "#") {
      // An odd number of backslashes at its end carries a comment on to the next line.
      const comment = /^#(?:\\[\s\S]|[^\\\n])*/.exec(source.slice(at))?.[0] ?? c;
      at += comment.length;
      tokens.push({ kind: "text", text: comment, from, to: at });
      continue;
    }
    if (c === '"') {
      at++;
      string(from);
      continue;
    }
    const inner = depths.length - 1;
    if (inner >= 0 && c === "(") depths[inner] = (depths[inner] ?? 0) + 1;
    if (inner >= 0 && c === ")") {
      if (depths[inner] === 0) {
        depths.pop();
        at++;
        string(from);
        continue;
      }
      depths[inner] = (depths[inner] ?? 0) - 1;
    }
    TOKEN.lastIndex = at;
    const text = TOKEN.exec(source)?.[0] ?? c;
    at += text.length;
    const kind = /^\$\w/.test(text)
      ? "variable"
      : /^@\w/.test(text)
        ? "format"
        : /^\.[A-Za-z_]/.test(text)
          ? "field"
          : /^[A-Za-z_]/.test(text)
            ? "name"
            : "symbol";
    tokens.push({ kind, text, from, to: at });
  }
  markKeys(tokens);
  return { tokens, definitions: definitionsOf(source, tokens) };
}

/** A name right after the `{` of an object, or after a `,` between its fields, is a key. */
function markKeys(tokens: Token[]) {
  const brackets: string[] = [];
  let before = "";
  for (const token of tokens) {
    if (token.kind === "text" && token.text.startsWith("#")) continue;
    if (token.kind === "name" && brackets.at(-1) === "{" && (before === "{" || before === ","))
      token.kind = "field";
    if (token.kind === "symbol") {
      if ("([{".includes(token.text)) brackets.push(token.text);
      if (")]}".includes(token.text)) brackets.pop();
    }
    before = token.text;
  }
}

function definitionsOf(source: string, tokens: Token[]): Definition[] {
  const definitions: Definition[] = [];
  const add = (token: Token, text: string, kind: Definition["kind"], what: string) =>
    definitions.push({ kind, text, source: what, from: token.from, to: token.to });
  const code = tokens.filter((t) => t.kind !== "text");
  code.forEach((token, i) => {
    const name = code[i + 1];
    if (token.text === "def" && name?.kind === "name") {
      const end = code.findIndex((t, j) => j > i && t.text === ":");
      const last = code[end];
      if (!last || end - i > 40) return;
      const head = source.slice(token.from, last.to);
      add(name, name.text, "name", head);
      // A parameter is a filter; `$x` is a variable, and a filter of that name too.
      for (const parameter of code.slice(i + 2, end)) {
        if (parameter.kind === "name") add(parameter, parameter.text, "name", head);
        if (parameter.kind === "variable") {
          add(parameter, parameter.text, "variable", head);
          add(parameter, parameter.text.slice(1), "name", head);
        }
      }
    }
    if (token.text === "label" && name?.kind === "variable")
      add(name, name.text, "variable", `label ${name.text}`);
    if (token.text === "as") {
      // A pattern: `$x`, `[$a, {$b, c: $d}]`, with others after `?//`.
      for (const part of code.slice(i + 1)) {
        if (["|", "(", "reduce", "foreach"].includes(part.text)) break;
        if (part.kind === "variable")
          add(part, part.text, "variable", source.slice(token.from, part.to));
      }
    }
  });
  return definitions;
}

/** The token at `offset`, or the one that ends there. */
export function tokenAt({ tokens }: Scan, offset: number): Token | undefined {
  return (
    tokens.find((t) => t.from <= offset && offset < t.to) ?? tokens.find((t) => t.to === offset)
  );
}

/** The definition a name at `offset` means: the newest one before it. */
export function definitionOf(scanned: Scan, token: Token): Definition | undefined {
  return scanned.definitions.findLast(
    (d) => d.kind === token.kind && d.text === token.text && d.from <= token.from,
  );
}

export function offsetAt(source: string, { line, character }: Position): number {
  let start = 0;
  for (let i = 0; i < line; i++) {
    const next = source.indexOf("\n", start);
    if (next < 0) return source.length;
    start = next + 1;
  }
  return Math.min(start + character, source.length);
}

export function rangeOf(source: string, from: number, to: number): Range {
  const position = (offset: number) => {
    const before = source.slice(0, offset);
    const line = before.split("\n").length - 1;
    return { line, character: offset - (before.lastIndexOf("\n") + 1) };
  };
  return { start: position(from), end: position(to) };
}
