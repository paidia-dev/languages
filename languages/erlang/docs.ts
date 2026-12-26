/**
 * Hover and completion for Erlang: OTP's own documentation (docs.json, written by
 * beam/docs.erl) and the names of the text. No Erlang runs for them.
 */
import type { CompletionItem, Position, TextDocument } from "@paidia/worker";
import { commentAbove, placeOf } from "../own-names.ts";
import { lines } from "./places.ts";

/** Its arguments, its `-spec` and its documentation (Markdown). */
export type FunctionDocs = [signature: string, spec: string, doc: string];

export interface Docs {
  modules: Record<string, { doc: string; functions: Record<string, FunctionDocs> }>;
  /** Functions of `erlang` called without the module (`length/1`). */
  imported: string[];
}

const KEYWORDS =
  "after and andalso band begin bnot bor bsl bsr bxor case catch div else end fun if maybe not of or orelse receive rem try when xor".split(
    " ",
  );
const ATTRIBUTES =
  "module export import record type opaque spec callback define include include_lib behaviour compile ifdef endif doc moduledoc export_type".split(
    " ",
  );

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, module: 9, keyword: 14, struct: 22, constant: 21 };

const ATOM = String.raw`[a-z][\p{L}\p{N}_@]*`;
const fence = (code: string) => `\`\`\`erlang\n${code}\n\`\`\``;

/** The name of `name/arity`. */
const bare = (key: string) => key.slice(0, key.lastIndexOf("/"));

export interface Local {
  name: string;
  arity: number;
  /** Its `-spec`, or else its first clause's head. */
  head: string;
  line: number;
  /** The first line of what is about it: its `-spec`, or its own. */
  from: number;
}

const COMMENTS = { line: /^%+/ };

/** How many arguments the call has that opens at `open`, if it also closes. */
export function arity(text: string, open: number): number | undefined {
  let depth = 0;
  let commas = 0;
  let empty = true;
  for (let i = open; i < text.length; i++) {
    const c = text[i] as string;
    if (c === "%") {
      const end = text.indexOf("\n", i);
      if (end < 0) return undefined;
      i = end;
    } else if (c === '"' || c === "'") {
      empty = false;
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "$") {
      empty = false;
      i += text[i + 1] === "\\" ? 2 : 1;
    } else if ("([{".includes(c)) {
      if (depth > 0) empty = false;
      depth++;
    } else if (")]}".includes(c)) {
      depth--;
      if (depth === 0) return empty ? 0 : commas + 1;
    } else if (c === "," && depth === 1) commas++;
    else if (/\S/.test(c)) empty = false;
  }
  return undefined;
}

/** The functions the text defines: a clause begins at the start of a line. */
export function locals(text: string): Local[] {
  const lineOf = (offset: number) => text.slice(0, offset).split("\n").length - 1;
  const specs = new Map<string, { head: string; from: number }>();
  for (const m of text.matchAll(
    new RegExp(String.raw`^-spec\s+(${ATOM})\s*\([\s\S]*?\.\s*$`, "gmu"),
  )) {
    const open = text.indexOf("(", m.index);
    specs.set(`${m[1]}/${arity(text, open)}`, { head: m[0].trimEnd(), from: lineOf(m.index) });
  }
  const found = new Map<string, Local>();
  for (const m of text.matchAll(new RegExp(String.raw`^(${ATOM})\s*\(`, "gmu"))) {
    const n = arity(text, m.index + m[0].length - 1);
    if (n === undefined) continue;
    const key = `${m[1]}/${n}`;
    if (found.has(key)) continue;
    const head = text.slice(m.index).split(/\s*(?:->|\bwhen\b|\n)/)[0] as string;
    const line = lineOf(m.index);
    found.set(key, {
      ...{ name: m[1] as string, arity: n, head, line, from: line },
      ...specs.get(key),
    });
  }
  return [...found.values()];
}

/** The word at a place, with the module before it (`lists:map`) and where it ends. */
function wordAt(text: string, position: Position) {
  const line = lines(text)[position.line] ?? "";
  const pattern = new RegExp(`(?:(${ATOM}):)?(${ATOM})`, "gu");
  for (const m of line.matchAll(pattern)) {
    const end = m.index + m[0].length;
    if (position.character < m.index || position.character > end) continue;
    const before = line.slice(0, m.index);
    if (/[\p{L}\p{N}_@?#$'"]$/u.test(before)) return undefined;
    const module = m[1];
    if (module !== undefined && position.character <= m.index + module.length)
      return { word: module, module: undefined, end, called: true };
    return { word: m[2] as string, module, end, called: false };
  }
  return undefined;
}

function described(all: [string, FunctionDocs][], module: string): string {
  return all
    .map(([, [signature, spec, doc]]) =>
      [fence(spec === "" ? `${module}:${signature}` : spec), doc.trim()].join("\n"),
    )
    .join("\n\n---\n\n");
}

/** The word at a place, and how many arguments follow it: `undefined` where neither a call nor `/N` does. */
function namedAt(text: string, position: Position) {
  const at = wordAt(text, position);
  if (at === undefined) return undefined;
  const line = lines(text)[position.line] ?? "";
  const rest = lines(text).slice(position.line).join("\n");
  const open = /^\s*\(/.exec(line.slice(at.end));
  const named = /^\/(\d+)/.exec(line.slice(at.end));
  const n = open ? arity(rest, at.end + open[0].length - 1) : named ? Number(named[1]) : undefined;
  return { ...at, n, isFunction: open !== null || named !== null };
}

/** The function of the text that the name at a place stands for. */
function ownAt(text: string, position: Position): Local | undefined {
  const at = namedAt(text, position);
  if (!at?.isFunction || at.module !== undefined || at.called) return undefined;
  const own = locals(text).filter((l) => l.name === at.word);
  return own.find((l) => l.arity === at.n) ?? own[0];
}

/** Where the function is defined whose name is at `position`. */
export function definition(document: Pick<TextDocument, "uri" | "text">, position: Position) {
  const own = ownAt(document.text, position);
  return own ? placeOf(document, own.line, own.name) : null;
}

export function hover(docs: Docs, text: string, position: Position): string | null {
  const at = namedAt(text, position);
  if (at === undefined) return null;
  const { word, module, n } = at;
  const of = (from: string) => {
    const all = Object.entries(docs.modules[from]?.functions ?? {}).filter(
      ([k]) => bare(k) === word,
    );
    const exact = all.filter(([k]) => k === `${word}/${n}`);
    return exact.length > 0 ? exact : all;
  };
  if (module !== undefined) {
    const all = of(module);
    return all.length === 0 ? null : described(all, module);
  }
  if (at.called) return about(docs, word);
  if (at.isFunction) {
    const own = ownAt(text, position);
    if (own)
      return [
        fence(own.head),
        commentAbove(text, own.from, COMMENTS),
        `Defined on line ${own.line + 1}.`,
      ]
        .filter(Boolean)
        .join("\n\n");
    const all = of("erlang").filter(([k]) => docs.imported.includes(k));
    if (all.length > 0) return described(all, "erlang");
  }
  return about(docs, word);
}

function about(docs: Docs, module: string): string | null {
  const found = docs.modules[module];
  return found ? `${fence(module)}\n${found.doc}` : null;
}

/** The first paragraph that says more than which call a function stands for (./beam/docs.erl). */
const summary = (text: string): string => {
  const paragraphs = text.split("\n\n");
  return paragraphs.find((p) => !p.startsWith("Equivalent to `")) ?? paragraphs[0] ?? "";
};

export function completion(docs: Docs, text: string, position: Position): CompletionItem[] {
  const line = (lines(text)[position.line] ?? "").slice(0, position.character);
  if (/^[^"]*%/.test(line)) return [];
  const functions = (module: string, keys: string[]): CompletionItem[] => {
    // One item for a name, whose detail is its forms.
    const byName = new Map<string, FunctionDocs[]>();
    for (const key of keys) {
      const f = docs.modules[module]?.functions[key];
      if (f) byName.set(bare(key), [...(byName.get(bare(key)) ?? []), f]);
    }
    return [...byName].map(([label, forms]) => ({
      label,
      kind: KIND.function,
      detail: forms.map((f) => f[0]).join("  "),
      documentation: { kind: "markdown", value: summary(forms[0]?.[2] ?? "") },
    }));
  };
  const remote = new RegExp(String.raw`(${ATOM}):[\p{L}\p{N}_@]*$`, "u").exec(line);
  if (remote) {
    const module = remote[1] as string;
    return functions(module, Object.keys(docs.modules[module]?.functions ?? {}));
  }
  const item = (label: string, kind: number): CompletionItem => ({ label, kind });
  if (/^-[a-z_]*$/.test(line)) return ATTRIBUTES.map((a) => item(a, KIND.keyword));
  const names = (pattern: RegExp) => [
    ...new Set([...text.matchAll(pattern)].map((m) => m[1] as string)),
  ];
  if (/#[a-z]?[\w@]*$/.test(line))
    return names(/^-record\(\s*([a-z][\w@]*)/gm).map((r) => item(r, KIND.struct));
  if (/\?\w*$/.test(line))
    return ["MODULE", "FUNCTION_NAME", "FUNCTION_ARITY", "LINE", "FILE"]
      .concat(names(/^-define\(\s*(\w+)/gm))
      .map((m) => item(m, KIND.constant));
  const typed = /[\p{L}_][\p{L}\p{N}_@]*$/u.exec(line)?.[0] ?? "";
  if (/^[\p{Lu}_]/u.test(typed))
    return names(/(?<![\p{L}\p{N}_@?#$'"])([\p{Lu}_][\p{L}\p{N}_@]*)/gu)
      .filter((v) => v !== typed && v !== "_")
      .map((v) => item(v, KIND.variable));
  return [
    ...[...new Map(locals(text).map((l) => [l.name, l])).values()].map((l) => ({
      ...item(l.name, KIND.function),
      detail: l.head,
    })),
    ...functions("erlang", docs.imported),
    ...Object.entries(docs.modules).map(([m, { doc }]) => ({
      ...item(m, KIND.module),
      documentation: { kind: "markdown" as const, value: doc },
    })),
    ...KEYWORDS.map((k) => item(k, KIND.keyword)),
  ];
}
