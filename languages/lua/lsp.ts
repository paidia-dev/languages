/**
 * The language worker of the Lua package: Lua's own parser (lua.wasm,
 * playground.c) checks the text, so a syntax error is exactly the one a run
 * would report. Hover, completion and definitions know the standard library (docs.ts), the
 * names the chunk declares (scan.ts), and the modules of the site's libraries
 * that it requires (library.ts); a module that is not there is a warning.
 *
 * The run worker is a separate one (run.ts), so that a program that never
 * ends restarts the runner and not the editor.
 */
import { offsetAt, positionAt } from "@paidia/protocol";
import {
  type CompletionItem,
  type Diagnostic,
  type Position,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { available, listLibraries, readLibraries } from "../libraries.ts";
import { type Doc, doc, globals, KEYWORDS, LIBRARIES, members } from "./docs.ts";
import { type Engine, loadEngine } from "./engine.ts";
import type { LuaLibrary, Module, Value } from "./library.ts";
import { CHUNK, locate, syntaxRange } from "./messages.ts";
import { commentAbove, placeOf } from "../own-names.ts";
import { cursorAt, declared, declaredAt, required, requiredAt, tables, wordAt } from "./scan.ts";

/** LSP's completion item kinds. */
const KIND = { method: 2, function: 3, variable: 6, module: 9, value: 12, keyword: 14 } as const;

const fence = (code: string) => `\`\`\`lua\n${code}\n\`\`\``;

/** What a library module holds, by the module's name, with the library's own name. */
type Modules = ReadonlyMap<string, Module & { library: string }>;

/** The module that `name` is in this text: `local name = require "…"`. */
function moduleNamed(modules: Modules, text: string, name: string | undefined) {
  const call = name === undefined ? undefined : required(text).find((r) => r.name === name);
  const module = modules.get(call?.module ?? "");
  return module && { ...module, name: call?.module ?? "" };
}

const signature = (name: string, value: Value) =>
  value.parameters === undefined ? name : `${name} (${value.parameters})`;

/** A value of a library for the reader: how it is called, what its author says, where it is. */
const valueText = (name: string, value: Value) =>
  [
    fence(value.parameters === undefined ? `${name}: ${value.type}` : signature(name, value)),
    value.summary?.replaceAll("\n", "  \n"),
    value.place && `\`${value.place}\``,
  ]
    .filter(Boolean)
    .join("\n\n");

function hover(modules: Modules, text: string, position: Position): string | null {
  const offset = offsetAt(text, position);
  const call = required(text).find((r) => r.start <= offset && offset <= r.end);
  const called = modules.get(call?.module ?? "");
  if (call && called) return moduleText(call.module, called);
  const word = wordAt(text, offset);
  if (!word) return null;
  const holder = moduleNamed(modules, text, word.qualifier);
  const member = holder && Object.hasOwn(holder.members, word.word) && holder.members[word.word];
  if (member) return valueText(`${word.qualifier}.${word.word}`, member);
  const module = word.qualifier === undefined ? moduleNamed(modules, text, word.word) : undefined;
  if (module) return moduleText(module.name, module);
  if (word.qualifier !== undefined) {
    const fields = tables(text).fields(word.qualifier, offset);
    const field = fields?.find((f) => f.name === word.word);
    if (field)
      return declaredText(text, field.signature ?? `${word.qualifier}.${field.name}`, field.line);
    // `string.rep`, and `s:rep` with the receiver's type unknown: a string method.
    const found =
      doc(`${word.qualifier}.${word.word}`) ??
      doc(`${word.qualifier}:${word.word}`) ??
      (fields ? undefined : doc(`string.${word.word}`));
    return found ? docText(found) : null;
  }
  const found = doc(word.word);
  if (found) return docText(found);
  if (LIBRARIES.includes(word.word)) return `${fence(word.word)}\nThe ${word.word} library.`;
  const own =
    declaredAt(text, word.word, offset) ??
    declared(text).find((d) => d.name === word.word && d.kind !== "parameter");
  if (!own) return null;
  return declaredText(
    text,
    own.signature ?? `${own.kind === "parameter" ? "(parameter) " : "local "}${own.name}`,
    own.line,
  );
}

const docText = (found: Doc) => `${fence(found.signature)}\n${found.summary}`;

const declaredText = (text: string, signature: string, line: number) =>
  [fence(signature), commentAbove(text, line, { line: /^--+/ }), `Declared on line ${line + 1}.`]
    .filter(Boolean)
    .join("\n\n");

/** Where the text declares the name or the field at `position`. */
function definition(document: TextDocument, position: Position) {
  const { text } = document;
  const offset = offsetAt(text, position);
  const word = wordAt(text, offset);
  if (!word) return null;
  const found =
    word.qualifier === undefined
      ? declaredAt(text, word.word, offset)
      : tables(text)
          .fields(word.qualifier, offset)
          ?.find((f) => f.name === word.word);
  return found ? placeOf(document, found.line, found.name) : null;
}

const moduleText = (name: string, module: Module & { library: string }) =>
  `${valueText(name, module)}\n\nThe module \`${name}\` of the library ${module.library}.`;

function completion(modules: Modules, text: string, position: Position): CompletionItem[] {
  const offset = offsetAt(text, position);
  const typed = requiredAt(text, offset);
  if (typed !== undefined)
    return [...modules].map(([name, module]) => ({
      label: name,
      kind: KIND.module,
      detail: module.library,
      // The name's dots are part of it.
      textEdit: {
        range: { start: positionAt(text, offset - typed.length), end: position },
        newText: name,
      },
    }));
  const cursor = cursorAt(text, offset);
  if (!cursor) return [];
  const item = (label: string, kind: number, d?: Doc): CompletionItem => ({
    label,
    kind,
    ...(d ? { detail: d.signature, documentation: { kind: "markdown", value: d.summary } } : {}),
  });
  const module = moduleNamed(modules, text, cursor.qualifier);
  if (module)
    return Object.entries(module.members)
      .filter(([, value]) => !cursor.method || value.type === "function")
      .map(([name, value]) => ({
        label: name,
        kind: value.type === "function" ? KIND.function : KIND.value,
        detail: signature(name, value),
        ...(value.summary === undefined
          ? {}
          : { documentation: { kind: "markdown" as const, value: value.summary } }),
      }));
  if (cursor.qualifier !== undefined) {
    const { fields, methods } = tables(text);
    const known = fields(cursor.qualifier, offset);
    const library = members(cursor.qualifier, cursor.method ? ":" : ".");
    // After `s:` with the type unknown: the text's own methods, and those of a string.
    const unknown = cursor.method && !known && library.length === 0;
    return [
      ...(known ?? (unknown ? methods : []))
        // The name being typed may declare itself. After a colon only what can be called.
        .filter((f) => f.name !== cursor.prefix && (!cursor.method || f.signature !== undefined))
        .map((f) => ({
          label: f.name,
          kind:
            f.signature === undefined ? KIND.value : cursor.method ? KIND.method : KIND.function,
          ...(f.signature === undefined ? {} : { detail: f.signature }),
        })),
      ...(unknown ? members("string") : library)
        .filter((m) => !cursor.method || m.doc.kind === "function")
        .map((m) =>
          item(
            m.short,
            cursor.method ? KIND.method : m.doc.kind === "function" ? KIND.function : KIND.value,
            m.doc,
          ),
        ),
    ];
  }
  return [
    ...declared(text)
      // The name being typed declares itself.
      .filter((d) => d.name !== cursor.prefix)
      .map((d) => item(d.name, d.kind === "function" ? KIND.function : KIND.variable)),
    ...globals().map((d) => item(d.name, d.kind === "function" ? KIND.function : KIND.value, d)),
    ...LIBRARIES.map((l) => item(l, KIND.module)),
    ...KEYWORDS.map((k) => item(k, KIND.keyword)),
  ];
}

/** The modules of Lua itself, which `require` gives too. */
const OWN = new Set(["_G", "package", ...LIBRARIES]);

function diagnose(engine: Engine, modules: Modules, there: string, text: string): Diagnostic[] {
  const outcome = engine.check(text);
  if (outcome.status === 0)
    return required(text)
      .filter((r) => !OWN.has(r.module) && !modules.has(r.module))
      .map((r) => ({
        range: { start: positionAt(text, r.start), end: positionAt(text, r.end) },
        severity: 2,
        source: "lua",
        message: `module '${r.module}' not found: this playground has ${there || "no libraries"}`,
      }));
  const located = locate(outcome.text);
  return [
    {
      range: located
        ? syntaxRange(text, located)
        : { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      severity: 1,
      source: "lua",
      message: located ? located.message : outcome.text.replace(`${CHUNK}:`, "").trim(),
    },
  ];
}

async function start(): Promise<Server> {
  const [engine, libraries] = await Promise.all([
    fetch("lua.wasm")
      .then((r) => r.arrayBuffer())
      .then(loadEngine),
    listLibraries(),
  ]);
  const held = await readLibraries<LuaLibrary>(libraries);
  const modules: Modules = new Map(
    libraries.flatMap(({ name: library }, i) =>
      Object.entries(held[i]?.modules ?? {}).map(([name, module]) => [
        name,
        { ...module, library },
      ]),
    ),
  );
  const there = available(libraries);
  return {
    name: "lua",
    version: engine.version,
    capabilities: { completionProvider: { triggerCharacters: [".", ":", '"', "'"] } },
    diagnose: (document) => diagnose(engine, modules, there, document.text),
    hover: (document, position) => hover(modules, document.text, position),
    completion: (document, position) => completion(modules, document.text, position),
    requests: {
      "textDocument/definition": ({ position }, _, document) => definition(document, position),
    },
  };
}

serve(start());
