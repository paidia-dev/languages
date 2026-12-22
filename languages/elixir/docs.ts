/**
 * Hover and completion for Elixir: its library's own documentation (docs.json, written by
 * beam/docs.exs) and the modules and functions of the text. No Elixir runs for them.
 */
import type { CompletionItem, Position } from "@paidia/worker";
import { lines } from "../erlang/places.ts";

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
  /** `def area(shape)`, as the text has it. */
  head: string;
  line: number;
}

/** The functions and macros the text defines, each by its first clause. */
export function locals(text: string): Local[] {
  const found = new Map<string, Local>();
  /** The modules a line is in, by the indentation of their `defmodule`. */
  const inside: { indent: number; name: string }[] = [];
  const module = new RegExp(`^(\\s*)defmodule\\s+(${MODULE})`, "u");
  const definition = new RegExp(
    `^(\\s*)((?:def|defp|defmacro|defmacrop|defguard|defguardp)\\s+(${NAME})(?:\\(.*?\\))?)(?=\\s|,|$)`,
    "u",
  );
  for (const [number, line] of lines(text).entries()) {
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
    const m = definition.exec(line);
    if (!m) continue;
    const of = inside.at(-1)?.name ?? "";
    const key = `${of}.${m[3]}`;
    if (!found.has(key))
      found.set(key, { module: of, name: m[3] as string, head: m[2] as string, line: number });
  }
  return [...found.values()];
}

/** The word at a place: a module, or a name with the module before it (`Enum.map`). */
function wordAt(text: string, position: Position): { module?: string; name?: string } | undefined {
  const line = lines(text)[position.line] ?? "";
  for (const m of line.matchAll(new RegExp(`(?:(${MODULE})(?:\\.(${NAME}))?|(${NAME}))`, "gu"))) {
    if (position.character < m.index || position.character > m.index + m[0].length) continue;
    const before = line.slice(0, m.index);
    // An atom, an attribute, a key, or a call on what a variable holds.
    if (/[\p{L}\p{N}_@:.]$/u.test(before) && !before.endsWith("..")) return undefined;
    if (/^:(?!:)/.test(line.slice(m.index + m[0].length))) return undefined;
    const [, module, called, name] = m;
    if (module === undefined) return { name: name as string };
    return called === undefined || position.character <= m.index + module.length
      ? { module }
      : { module, name: called };
  }
  return undefined;
}

export function hover(docs: Docs, text: string, position: Position): string | null {
  const at = wordAt(text, position);
  if (at === undefined) return null;
  const { module, name } = at;
  if (name === undefined) {
    const found = docs.modules[module as string];
    return found ? `${fence(module as string)}\n${found.doc}` : null;
  }
  const own = locals(text).find(
    (l) => l.name === name && (module === undefined || l.module === module),
  );
  if (own) return `${fence(own.head)}\nDefined on line ${own.line + 1}.`;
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
    of.map((l): CompletionItem => ({ ...item(l.name, KIND.function), detail: l.head }));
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
