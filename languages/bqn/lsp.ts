/**
 * The language worker of the BQN package: diagnostics from CBQN's compiler, which it asks to
 * compile the document and never to run it; hover with the help pages of BQN's own project;
 * completion of glyphs after `\`, of system values and of the document's names; and a formatter that puts
 * the glyph for each `\` and key (input.ts).
 *
 * The run worker is a separate one (run.ts), so that a program that never ends restarts the
 * runner and not the editor.
 */
import {
  type CompletionItem,
  type Diagnostic,
  type Document,
  type Position,
  serve,
} from "@paidia/worker";
import { type Failure, loadEngine } from "./engine.ts";
import type { Reference } from "./help.ts";
import { glyphCompletion, toGlyphs } from "./input.ts";
import { rangeOf } from "./places.ts";
import { plain, type Token, tokens } from "./tokens.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** Where the token `at` starts and ends in `text`. */
function rangeAt(text: string, at: Token) {
  const position = (offset: number): Position => {
    const before = text.slice(0, offset);
    return {
      line: before.split("\n").length - 1,
      character: offset - (before.lastIndexOf("\n") + 1),
    };
  };
  return { start: position(at.start), end: position(at.start + at.text.length) };
}

/** Text as Markdown code, whatever backquotes it holds. */
const code = (text: string) => (text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``);

function offsetOf(text: string, { line, character }: Position): number {
  const lines = text.split("\n");
  return lines.slice(0, line).reduce((sum, l) => sum + l.length + 1, 0) + character;
}

function diagnostic(failure: Failure, text: string): Diagnostic {
  // An unknown system value has no place: the message names it.
  const [named] = /•\S+/u.exec(failure.message) ?? [];
  const token =
    named && tokens(text).find((t) => t.type === "name" && plain(t.text) === plain(named));
  const [place] = failure.places;
  const range = place ? rangeOf(place, text) : token ? rangeAt(text, token) : undefined;
  return {
    range: range ?? { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    severity: 1,
    source: "bqn",
    message: failure.message,
  };
}

async function start() {
  const [engine, reference] = await Promise.all([
    loadEngine(),
    fetch("reference.json").then((r) => r.json() as Promise<Reference>),
  ]);
  const { keys, glyphs, system } = reference;
  const keyOf = new Map(Object.entries(keys).map(([key, glyph]) => [glyph, key]));
  const systemNames = new Map(Object.keys(system).map((name) => [plain(name), name]));
  const texts = new Map<string, string>();

  const hover = ({ text }: Document, position: Position): string | null => {
    const offset = offsetOf(text, position);
    const token = tokens(text).find((t) => t.start <= offset && offset < t.start + t.text.length);
    const page = token && token.type !== "string" ? glyphs[token.text] : undefined;
    if (page) {
      const key = keyOf.get((token as Token).text);
      return key === undefined ? page.help : `${page.help}\n\nTyped as ${code(`\\${key}`)}.`;
    }
    const name = token?.type === "name" ? systemNames.get(plain(token.text)) : undefined;
    return name === undefined ? null : `\`${name}\`\n\n${system[name]}`;
  };

  const completion = ({ text }: Document, position: Position): CompletionItem[] => {
    const before = (text.split("\n")[position.line] ?? "").slice(0, position.character);
    const glyphItems = glyphCompletion(before, position, reference);
    if (glyphItems) return glyphItems;
    const word = /•?[A-Za-z0-9_]*$/u.exec(before)?.[0] ?? "";
    if (word === "") return [];
    const range = {
      start: { line: position.line, character: position.character - word.length },
      end: position,
    };
    const offset = offsetOf(text, position);
    const all = tokens(text);
    const here = all.find((t) => t.start < offset && offset <= t.start + t.text.length);
    if (here && here.type !== "name") return [];
    const names = new Set(
      all
        .filter((t) => t.type === "name" && t !== here && !t.text.startsWith("•"))
        .map((t) => t.text),
    );
    // The editor matches a label with the word after `•`, which is no letter to it.
    const bare = word.startsWith("•");
    return [
      ...(bare
        ? []
        : [...names].map((label) => ({ label, kind: 6, textEdit: { range, newText: label } }))),
      ...Object.entries(system).map(([name, does]) => ({
        label: bare ? name.slice(1) : name,
        kind: 9,
        documentation: { kind: "markdown" as const, value: does },
        textEdit: { range, newText: name },
      })),
    ];
  };

  const formatting = (params: unknown) => {
    const text = texts.get((params as { textDocument: { uri: string } }).textDocument.uri);
    const formatted = text === undefined ? undefined : toGlyphs(text, keys);
    if (text === undefined || formatted === undefined || formatted === text) return [];
    const whole = rangeAt(text, { type: "glyph", text, start: 0 });
    return [{ range: whole, newText: formatted }];
  };

  serve({
    name: "bqn",
    version: __CBQN_VERSION__,
    capabilities: {
      // `\` and the key after it, `•`, and no letters: the editor asks for those itself.
      completionProvider: {
        triggerCharacters: ["\\", "•", ...Object.keys(keys).filter((k) => !/[A-Za-z0-9]/.test(k))],
      },
      documentFormattingProvider: true,
    },
    diagnose: async (document: Document): Promise<Diagnostic[]> => {
      texts.set(document.uri, document.text);
      const failure = await engine.check(document.text);
      return failure ? [diagnostic(failure, document.text)] : [];
    },
    hover,
    completion,
    requests: { "textDocument/formatting": formatting },
  });
}

declare const __CBQN_VERSION__: string;

world.starting(start());
