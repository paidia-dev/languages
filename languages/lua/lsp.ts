/**
 * The language worker of the Lua package: Lua's own parser (lua.wasm,
 * playground.c) checks the text, so a syntax error is exactly the one a run
 * would report. Hover and completion know the standard library (docs.ts), the
 * names the chunk declares (scan.ts), and the modules of the site's libraries
 * that it requires (library.ts); a module that is not there is a warning.
 *
 * The run worker is a separate one (run.ts), so that a program that never
 * ends restarts the runner and not the editor.
 */
import { type CompletionItem, type Diagnostic, type Position, serve } from "@paidia/worker";
import { available, listLibraries, readLibraries } from "../libraries.ts";
import { type Doc, doc, globals, KEYWORDS, LIBRARIES, members } from "./docs.ts";
import { type Engine, loadEngine } from "./engine.ts";
import type { LuaLibrary, Module, Value } from "./library.ts";
import { CHUNK, locate, syntaxRange } from "./messages.ts";
import { cursorAt, declared, required, requiredAt, wordAt } from "./scan.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND = { method: 2, function: 3, variable: 6, module: 9, value: 12, keyword: 14 } as const;

/** The offset of an LSP position (a line and a UTF-16 column) in `text`. */
function offsetOf(text: string, position: Position): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return Math.min(offset + position.character, text.length);
}

/** The position of an offset in `text`. */
function positionOf(text: string, offset: number): Position {
  const before = text.slice(0, offset).split("\n");
  return { line: before.length - 1, character: (before.at(-1) ?? "").length };
}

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
  const offset = offsetOf(text, position);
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
  // `string.rep`, and `s:rep` with the receiver's type unknown: a string method.
  const found =
    word.qualifier === undefined
      ? doc(word.word)
      : (doc(`${word.qualifier}.${word.word}`) ?? doc(`string.${word.word}`));
  if (found) return `${fence(found.signature)}\n${found.summary}`;
  if (word.qualifier !== undefined) return null;
  if (LIBRARIES.includes(word.word)) return `${fence(word.word)}\nThe ${word.word} library.`;
  const own = declared(text).find((d) => d.name === word.word);
  if (!own) return null;
  const signature =
    own.signature ?? `${own.kind === "parameter" ? "(parameter) " : "local "}${own.name}`;
  return `${fence(signature)}\nDeclared on line ${own.line + 1}.`;
}

const moduleText = (name: string, module: Module & { library: string }) =>
  `${valueText(name, module)}\n\nThe module \`${name}\` of the library ${module.library}.`;

function completion(modules: Modules, text: string, position: Position): CompletionItem[] {
  const offset = offsetOf(text, position);
  const typed = requiredAt(text, offset);
  if (typed !== undefined)
    return [...modules].map(([name, module]) => ({
      label: name,
      kind: KIND.module,
      detail: module.library,
      // The name's dots are part of it.
      textEdit: {
        range: { start: positionOf(text, offset - typed.length), end: position },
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
  if (cursor.method || cursor.qualifier !== undefined) {
    // After `s:` the type is unknown: offer the string methods, the usual case.
    const library = cursor.method ? "string" : (cursor.qualifier ?? "");
    return members(library)
      .filter((m) => !cursor.method || m.doc.kind === "function")
      .map((m) =>
        item(
          m.short,
          cursor.method ? KIND.method : m.doc.kind === "function" ? KIND.function : KIND.value,
          m.doc,
        ),
      );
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
        range: { start: positionOf(text, r.start), end: positionOf(text, r.end) },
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

async function start() {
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
  serve({
    name: "lua",
    version: engine.version,
    capabilities: { completionProvider: { triggerCharacters: [".", ":", '"', "'"] } },
    diagnose: (document) => diagnose(engine, modules, there, document.text),
    hover: (document, position) => hover(modules, document.text, position),
    completion: (document, position) => completion(modules, document.text, position),
  });
}

world.starting(start());
