/**
 * Hover and completion for Elixir: its library's own documentation (docs.json, written by
 * beam/docs.exs) and the modules and functions of the text. No Elixir runs for them.
 */
import type { CompletionItem, Position, TextDocument } from "@paidia/worker";
import { lines } from "../erlang/places.ts";
import { commentAbove, placeOf } from "../own-names.ts";
import { attributeEnd, code, counted } from "./scan.ts";

/** Its arguments, its `@spec` and its documentation (Markdown). */
export type FunctionDocs = [signature: string, spec: string, doc: string];

export interface Docs {
  modules: Record<string, { doc: string; functions: Record<string, FunctionDocs> }>;
}

/** What a program calls without naming the module. */
const IMPORTED = ["Kernel", "Kernel.SpecialForms"];
const KEYWORDS = "after and catch do else end false fn in nil not or rescue true when".split(" ");
const ATTRIBUTES =
  "after_compile before_compile behaviour callback compile derive doc enforce_keys impl moduledoc opaque spec tag type typedoc typep".split(
    " ",
  );

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, module: 9, keyword: 14 };

const MODULE = String.raw`\p{Lu}[\p{L}\p{N}_]*(?:\.\p{Lu}[\p{L}\p{N}_]*)*`;
const NAME = String.raw`[\p{Ll}_][\p{L}\p{N}_]*[?!]?`;
const fence = (code: string) => `\`\`\`elixir\n${code}\n\`\`\``;

/** The name of `name/arity`. */
const bare = (key: string) => key.slice(0, key.lastIndexOf("/"));

export interface Local {
  /** The module it is in, "" outside any. */
  module: string;
  name: string;
  /** The most arguments that it takes, and the fewest: the others have a default. */
  arity: number;
  least: number;
  /** `def area(shape)`, as the text has it. */
  head: string;
  line: number;
  /** The first line of what is about it: its `@doc` or `@spec`, or its own. */
  from: number;
  spec: string;
  /** Its `@doc` (Markdown). */
  doc: string;
}

/** What a `@doc` says; "" for `@doc false`. */
function documentation(attribute: string): string {
  const [, sigil, long, short] =
    /^@doc\s+(~[sS])?(?:"""[^\n]*\n([\s\S]*?)"""|"((?:\\.|[^"\\])*)")/.exec(attribute) ?? [];
  const said = long ?? short ?? "";
  // What stands left of the closing quotes is indentation.
  const indent = /[ \t]*$/.exec(long ?? "")?.[0] ?? "";
  const lines = said.split("\n").map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l));
  const text = lines.join("\n").trim();
  return sigil === "~S" ? text : text.replaceAll("\\n", "\n").replace(/\\([\s\S])/g, "$1");
}

/** The functions and macros the text defines, each by its first clause, and the module of each line. */
function scan(source: string): { locals: Local[]; modules: string[] } {
  const text = source.replace(/\r\n?/g, "\n");
  const clean = code(text);
  const found = new Map<string, Local>();
  const modules: string[] = [];
  const original = lines(text);
  /** The attributes above the next definition, and the offset where the last of them ends. */
  let about = { from: -1, spec: [] as string[], doc: "" };
  let end = 0;
  let offset = 0;
  /** The modules a line is in, by the indentation of their `defmodule`. */
  const inside: { indent: number; name: string }[] = [];
  const module = new RegExp(`^(\\s*)defmodule\\s+(${MODULE})`, "u");
  const definition = new RegExp(
    `^(\\s*)((?:def|defp|defmacro|defmacrop|defguard|defguardp)\\s+(${NAME})(?:\\(.*?\\))?)(?=\\s|,|$)`,
    "u",
  );
  for (const [number, line] of lines(clean).entries()) {
    const start = offset;
    offset += line.length + 1;
    modules[number] = inside.at(-1)?.name ?? "";
    if (start < end) continue;
    const indent = line.length - line.trimStart().length;
    while (line.trim() !== "" && inside.length > 0 && indent <= (inside.at(-1)?.indent ?? 0))
      inside.pop();
    const opened = module.exec(line);
    if (opened) {
      const parent = inside.at(-1)?.name;
      const name = opened[2] as string;
      inside.push({ indent, name: parent === undefined ? name : `${parent}.${name}` });
      continue;
    }
    const attribute = /^\s*@(\w+)/.exec(line);
    if (attribute) {
      const from = start + indent;
      end = attributeEnd(clean, from);
      const said = text.slice(from, end).trim();
      if (about.from < 0) about.from = number;
      if (attribute[1] === "spec")
        about.spec.push(said.replaceAll(`\n${" ".repeat(indent)}`, "\n"));
      if (attribute[1] === "doc") about.doc = documentation(said) || about.doc;
      continue;
    }
    if (line.trim() === "") continue;
    const above = about;
    about = { from: -1, spec: [], doc: "" };
    const m = definition.exec(line);
    if (!m) continue;
    const of = inside.at(-1)?.name ?? "";
    const [whole, , , name = ""] = m;
    const open = whole.indexOf("(");
    const { all: arity, defaults } = (open >= 0 && counted(clean, start + open)) || {
      all: 0,
      defaults: 0,
    };
    const key = `${of}.${name}/${arity}`;
    if (!found.has(key))
      found.set(key, {
        module: of,
        name,
        arity,
        least: arity - defaults,
        head: (original[number] ?? "").slice(indent, whole.length),
        line: number,
        from: above.from < 0 ? number : above.from,
        spec: above.spec.join("\n"),
        doc: above.doc,
      });
  }
  return { locals: [...found.values()], modules };
}

export const locals = (text: string): Local[] => scan(text).locals;

interface Word {
  module?: string;
  name?: string;
  /** Where it starts and ends on its line, the module included. */
  start: number;
  end: number;
}

/** The word at a place in code: a module, or a name with the module before it (`Enum.map`). */
function wordAt(text: string, position: Position): Word | undefined {
  const line = lines(code(text))[position.line] ?? "";
  for (const m of line.matchAll(new RegExp(`(?:(${MODULE})(?:\\.(${NAME}))?|(${NAME}))`, "gu"))) {
    if (position.character < m.index || position.character > m.index + m[0].length) continue;
    const before = line.slice(0, m.index);
    // An atom, an attribute, a key, or a call on what a variable holds.
    if (/[\p{L}\p{N}_@:.]$/u.test(before) && !before.endsWith("..")) return undefined;
    if (/^:(?!:)/.test(line.slice(m.index + m[0].length))) return undefined;
    const [, module, called, name] = m;
    const place = { start: m.index, end: m.index + m[0].length };
    if (module === undefined) return { name: name as string, ...place };
    return called === undefined || position.character <= m.index + module.length
      ? { module, ...place }
      : { module, name: called, ...place };
  }
  return undefined;
}

/** What begins an argument after a name and a space, and the words that do not. */
const ARGUMENT =
  /^[ \t]+(?!(?:and|or|in|not|when|do|end|else|rescue|catch|after)\b)(?:["'\p{L}\p{N}_@%{[]|:(?!:)|&(?!&)|~[a-zA-Z])/u;

/**
 * How many arguments the name at a place is given, "some" for a call without parentheses; nothing for
 * one that is no call, but a variable.
 */
function givenAt(clean: string, line: number, word: Word): number | "some" | undefined {
  const all = lines(clean);
  const before = [...all.slice(0, line), (all[line] ?? "").slice(0, word.start)].join("\n");
  const rest = [(all[line] ?? "").slice(word.end), ...all.slice(line + 1)].join("\n");
  const named = /&\s*$/.test(before) && /^\/(\d+)/.exec(rest);
  if (named) return Number(named[1]);
  const piped = /\|>\s*$/.test(before) ? 1 : 0;
  if (rest.startsWith("(")) {
    const given = counted(rest, 0);
    return given ? given.all + piped : "some";
  }
  if (ARGUMENT.test(rest)) return "some";
  const isHead = /\bdef\w*\s+$/.test(before);
  return isHead || piped > 0 || word.module !== undefined ? piped : undefined;
}

/**
 * The function or macro of the text that the name at a place calls: with that number of arguments, of
 * the module that it names, or else of the one that the call is in or of one that the text imports.
 */
function ownAt(text: string, position: Position): Local | undefined {
  const word = wordAt(text, position);
  if (word?.name === undefined) return undefined;
  const clean = code(text);
  const given = givenAt(clean, position.line, word);
  if (given === undefined) return undefined;
  const { locals, modules } = scan(text);
  const isPublic = ({ head }: Local) => !/^def(?:macro|guard)?p\b/.test(head);
  const fits = locals.filter(
    ({ name, least, arity }) =>
      name === word.name && (given === "some" || (least <= given && given <= arity)),
  );
  const one = (all: Local[]) => (all.length === 1 ? all[0] : undefined);
  if (word.module !== undefined)
    return one(fits.filter((l) => l.module === word.module && isPublic(l)));
  const here = fits.filter((l) => l.module === modules[position.line]);
  if (here.length > 0) return one(here);
  const imported = [...clean.matchAll(new RegExp(`^\\s*import\\s+(${MODULE})`, "gmu"))];
  return one(fits.filter((l) => isPublic(l) && imported.some(([, name]) => name === l.module)));
}

/** Where the function or macro is defined whose name is at `position`. */
export function definition(document: Pick<TextDocument, "uri" | "text">, position: Position) {
  const own = ownAt(document.text, position);
  return own ? placeOf(document, own.line, own.name) : null;
}

const COMMENTS = { line: /^#+/ };

export function hover(docs: Docs, text: string, position: Position): string | null {
  const at = wordAt(text, position);
  if (at === undefined) return null;
  const { module, name } = at;
  if (name === undefined) {
    const found = docs.modules[module as string];
    return found ? `${fence(module as string)}\n${found.doc}` : null;
  }
  const own = ownAt(text, position);
  if (own)
    return [
      fence([own.head, own.spec].filter(Boolean).join("\n")),
      commentAbove(text, own.from, COMMENTS) || commentAbove(text, own.line, COMMENTS),
      own.doc,
      `Defined on line ${own.line + 1}.`,
    ]
      .filter(Boolean)
      .join("\n\n");
  const all = (module === undefined ? IMPORTED : [module]).flatMap((from) =>
    Object.entries(docs.modules[from]?.functions ?? {})
      .filter(([key]) => bare(key) === name)
      .map(([, [signature, spec, doc]]) => {
        const shown = module === undefined ? signature : `${from}.${signature}`;
        return [fence(spec === "" ? shown : `${shown}\n${spec}`), doc.trim()].join("\n");
      }),
  );
  return all.length === 0 ? null : all.join("\n\n---\n\n");
}

export function completion(docs: Docs, text: string, position: Position): CompletionItem[] {
  const line = (lines(text)[position.line] ?? "").slice(0, position.character);
  if (/^[^"]*#(?!\{)/.test(line)) return [];
  const item = (label: string, kind: number): CompletionItem => ({ label, kind });
  const functions = (module: string): CompletionItem[] => {
    // One item for a name, whose detail is its forms.
    const byName = new Map<string, FunctionDocs[]>();
    for (const [key, f] of Object.entries(docs.modules[module]?.functions ?? {}))
      if (/^\p{L}/u.test(key)) byName.set(bare(key), [...(byName.get(bare(key)) ?? []), f]);
    return [...byName].map(([label, forms]) => ({
      ...item(label, KIND.function),
      detail: forms.map((f) => f[0]).join("  "),
      documentation: { kind: "markdown", value: (forms[0]?.[2] ?? "").split("\n\n")[0] ?? "" },
    }));
  };
  const defined = locals(text);
  const own = (of: Local[]) =>
    // One item for a name, by its first head.
    [...new Map(of.toReversed().map((l) => [l.name, l])).values()]
      .toReversed()
      .map((l): CompletionItem => ({ ...item(l.name, KIND.function), detail: l.head }));
  const modules = [
    ...new Set([...Object.keys(docs.modules), ...defined.map((l) => l.module)]),
  ].filter((m) => m !== "");

  const remote = new RegExp(`(${MODULE})\\.[\\p{L}\\p{N}_]*$`, "u").exec(line);
  if (remote) {
    const module = remote[1] as string;
    const below = modules
      .filter((m) => m.startsWith(`${module}.`))
      .map((m) => (m.slice(module.length + 1).split(".") as [string])[0]);
    return [
      ...own(defined.filter((l) => l.module === module)),
      ...functions(module),
      ...[...new Set(below)].map((m) => item(m, KIND.module)),
    ];
  }
  if (/@[a-z_]*$/.test(line)) return ATTRIBUTES.map((a) => item(a, KIND.keyword));
  // An atom, or a field of what a variable holds.
  if (/(?:^|[^:]):\w*$|\w\.\w*$/.test(line)) return [];
  const typed = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(line)?.[0] ?? "";
  if (/^\p{Lu}/u.test(typed))
    return [...new Set(modules.map((m) => (m.split(".") as [string])[0]))].map((m) => ({
      ...item(m, KIND.module),
      ...(docs.modules[m] && {
        documentation: { kind: "markdown" as const, value: docs.modules[m].doc },
      }),
    }));
  const known = new Set([...KEYWORDS, ...defined.map((l) => l.name)]);
  const variables = [
    ...text.matchAll(/(?<![\p{L}\p{N}_@:.])([\p{Ll}_][\p{L}\p{N}_]*)\s*(?==[^=~]|<-|->|,|\)|\])/gu),
  ]
    .map((m) => m[1] as string)
    .filter((v) => v !== typed && v !== "_" && !known.has(v));
  return [
    ...own(defined),
    ...[...new Set(variables)].map((v) => item(v, KIND.variable)),
    ...IMPORTED.flatMap(functions),
    ...KEYWORDS.map((k) => item(k, KIND.keyword)),
  ];
}
