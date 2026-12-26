/**
 * What the editor says of nixpkgs' `lib`, which nil does not know: the names in it, or in a part of it,
 * at a place of an expression, and their documentation. The names come from a list made in the build
 * (names-gen.ts).
 */
import type { CompletionItem } from "@paidia/worker";

/** LSP's kinds of an item. */
export const FUNCTION = 3;
export const VALUE = 6;
export const SET = 9;

/** The kind of a name, its documentation, and for one of `lib` itself the part that has that. */
export type Known = [kind: number, doc?: string, part?: string];
/** The names of each part of `lib` (`strings`, `attrsets`), those of `lib` itself under "". */
export type Names = Record<string, Record<string, Known>>;

const NAME = "[a-zA-Z_][\\w'-]*";
const LIBRARY = "(?:\\(\\s*)?import\\s*<nixpkgs\\/lib>\\s*\\)?";

/** The documentation comment that ends above a line, as Markdown without the marks of nixpkgs' manual. */
export function documentationAt(lines: readonly string[], line: number): string {
  if (!/\*\/\s*$/.test(lines[line - 1] ?? "")) return "";
  const from = lines.findLastIndex((l, i) => i < line && l.includes("/*"));
  if (!/^\s*\/\*\*/.test(lines[from] ?? "")) return "";
  const said = lines
    .slice(from, line)
    .join("\n")
    .replace(/^\s*\/\*\*/, "")
    .replace(/\*\/\s*$/, "")
    .split("\n");
  const indents = said.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length);
  const indent = Math.min(...(indents.length > 1 && said[0]?.trim() ? indents.slice(1) : indents));
  return said
    .map((l, i) => (i === 0 ? l.trim() : l.slice(indent)))
    .filter((l) => !/^\s*:::/.test(l))
    .join("\n")
    .replace(/^: +/gm, "")
    .replace(/[ \t]*\{#[\w.-]+\}/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The names by which an expression calls `lib`. */
function called(text: string): string[] {
  const bound = [...text.matchAll(new RegExp(`(${NAME})\\s*=\\s*${LIBRARY}\\s*;`, "g"))].map(
    ([, name = ""]) => name,
  );
  // `lib` is nixpkgs' by custom, but where the text makes another.
  const own = /(?<![\w.'-])lib\s*=\s*([^;]*)/.exec(text)?.[1];
  return own === undefined || /\blib\b|nixpkgs/.test(own) ? [...new Set(["lib", ...bound])] : bound;
}

/** Each `with` in `before` that opens a part of `lib`, and the part: `with lib;`, `with lib.strings;`. */
function opened(text: string, before: string, names: Names): { at: number; part: string }[] {
  const library = `(?:${called(text).join("|") || "(?!)"}|${LIBRARY})`;
  return [...before.matchAll(new RegExp(`\\bwith\\s+${library}(?:\\.(${NAME}))?\\s*;`, "g"))]
    .map(({ index, 1: part = "" }) => ({ at: index, part }))
    .filter(({ part }) => Object.hasOwn(names, part));
}

/** The part before the last dot of `path`, if it is one of `lib`'s: "" for `lib.map`. */
function partOf(text: string, path: string, names: Names): string | undefined {
  const [first = "", ...parts] = path.split(".").slice(0, -1);
  if (!called(text).includes(first) || parts.length > 1) return undefined;
  const part = parts[0] ?? "";
  return Object.hasOwn(names, part) ? part : undefined;
}

/** What matters in code, and in each kind of string, to know where they end. */
const TOKENS = {
  code: /[a-zA-Z_][\w'-]*|#.*|\/\*[\s\S]*?(?:\*\/|$)|''|["{}]/g,
  '"': /\\[\s\S]|\$\$|\$\{|"/g,
  "''": /''(?:'|\$|\\[\s\S])|\$\$|\$\{|''/g,
} as const;

/** Whether what follows `before` is code: no comment, and no string but for what is in its `${ }`. */
function isCode(before: string): boolean {
  /** What is open: a string, or the braces in one or in code. */
  const open: (keyof typeof TOKENS)[] = [];
  let at = 0;
  for (;;) {
    const inside = open.at(-1) ?? "code";
    const token = TOKENS[inside];
    token.lastIndex = at;
    const said = token.exec(before)?.[0];
    if (said === undefined) return inside === "code";
    at = token.lastIndex;
    if (said === "{" || said === "${") open.push("code");
    else if (said === "}" || (inside !== "code" && said === inside)) open.pop();
    else if (said === '"' || said === "''") open.push(said);
    else if (/^#|^\/\*(?![\s\S]*\*\/)/.test(said) && at === before.length) return false;
  }
}

const documentation = (names: Names, part: string, name: string): string | undefined => {
  const [, doc, from] = names[part]?.[name] ?? [];
  return from === undefined ? doc : names[from]?.[name]?.[1];
};

/** Whether an expression may name something of `lib`: only then is the list worth its load. */
export const mentions = (text: string): boolean => /\blib\b/.test(text);

/** The names of `lib` that can stand at an offset. */
export function completion(names: Names, text: string, offset: number): CompletionItem[] {
  const before = text.slice(0, offset);
  if (!isCode(before)) return [];
  const path = new RegExp(`(?:${NAME}\\.)*(?:${NAME})?$`).exec(before)?.[0] ?? "";
  // After a dot of anything else no name of `lib` follows.
  if (!path.includes(".") && /[.)"}]\.?$/.test(before.slice(0, before.length - path.length)))
    return [];
  const part = partOf(text, path, names);
  const parts =
    part !== undefined
      ? [part]
      : path.includes(".")
        ? []
        : opened(text, before, names).map((w) => w.part);
  return parts.flatMap((part) =>
    Object.entries(names[part] ?? {}).map(([label, [kind, , from]]): CompletionItem => {
      const value = documentation(names, part, label);
      return {
        label,
        kind,
        detail: ["lib", from ?? part, label].filter(Boolean).join("."),
        ...(value ? { documentation: { kind: "markdown", value } } : {}),
      };
    }),
  );
}

/**
 * What is known of the name of `lib` at an offset, as Markdown. `withs` are the places of the `with`
 * that a name alone can come from, the nearest first: none for one that the text or Nix itself binds.
 */
export function hover(
  names: Names,
  text: string,
  offset: number,
  withs: readonly number[],
): string | null {
  const start = new RegExp(`(?:${NAME}\\.)*[\\w'-]*$`).exec(text.slice(0, offset))?.index ?? offset;
  const path = new RegExp(`^(?:${NAME}\\.)*${NAME}`).exec(text.slice(start));
  // The name the offset is on, not the whole path.
  const end = text.slice(offset).search(/[^\w'-]|$/) + offset - start;
  const shown = path?.[0].slice(0, end) ?? "";
  const name = shown.split(".").at(-1) ?? "";
  if (name === "" || !isCode(text.slice(0, start))) return null;
  // The key of a set: `lib.version = 1;`.
  if (/^\s*=(?!=)/.test(text.slice(start + shown.length))) return null;
  const before = partOf(text, shown, names);
  const parts =
    before !== undefined
      ? [before]
      : shown.includes(".")
        ? []
        : withs.flatMap((at) =>
            opened(text, text.slice(0, start), names)
              .filter((one) => one.at === at)
              .map((one) => one.part),
          );
  const part = parts.find((part) => Object.hasOwn(names[part] ?? {}, name));
  if (part === undefined) return null;
  const from = names[part]?.[name]?.[2] ?? part;
  const title = `\`${["lib", from, name].filter(Boolean).join(".")}\``;
  return [title, documentation(names, part, name)].filter(Boolean).join("\n\n");
}
