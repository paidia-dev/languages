/**
 * The language worker of the Lua package: Lua's own parser (lua.wasm,
 * playground.c) checks the text, so a syntax error is exactly the one a run
 * would report. Hover and completion know the standard library (docs.ts) and
 * the names the chunk declares (scan.ts).
 *
 * The run worker is a separate one (run.ts), so that a program that never
 * ends restarts the runner and not the editor.
 */
import {
  type CompletionItem,
  type Diagnostic,
  type Position,
  serve,
} from "@code-playgrounds/worker";
import { type Doc, doc, globals, KEYWORDS, LIBRARIES, members } from "./docs.ts";
import { type Engine, loadEngine } from "./engine.ts";
import { CHUNK, locate, syntaxRange } from "./messages.ts";
import { cursorAt, declared, wordAt } from "./scan.ts";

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

const fence = (code: string) => `\`\`\`lua\n${code}\n\`\`\``;

function hover(text: string, position: Position): string | null {
  const word = wordAt(text, offsetOf(text, position));
  if (!word) return null;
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

function completion(text: string, position: Position): CompletionItem[] {
  const cursor = cursorAt(text, offsetOf(text, position));
  if (!cursor) return [];
  const item = (label: string, kind: number, d?: Doc): CompletionItem => ({
    label,
    kind,
    ...(d ? { detail: d.signature, documentation: { kind: "markdown", value: d.summary } } : {}),
  });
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

function diagnose(engine: Engine, text: string): Diagnostic[] {
  const outcome = engine.check(text);
  if (outcome.status === 0) return [];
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
  const engine = await loadEngine(await fetch("lua.wasm").then((r) => r.arrayBuffer()));
  serve({
    name: "lua",
    version: engine.version,
    capabilities: { completionProvider: { triggerCharacters: [".", ":"] } },
    diagnose: (document) => diagnose(engine, document.text),
    hover: (document, position) => hover(document.text, position),
    completion: (document, position) => completion(document.text, position),
  });
}

world.starting(start());
