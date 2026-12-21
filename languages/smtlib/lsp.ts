/**
 * The language worker of the SMT-LIB package: Z3 reads the script as the reader types, without
 * solving (analysis.ts), so an error in the editor is the one a run would report. Hover,
 * completion and go to definition know the names the script declares, with the sorts Z3 gives
 * them, and SMT-LIB's own names (docs.ts). The run worker is a separate one (run.ts): a long
 * search never holds the editor.
 */
import type { Position, Range } from "@paidia/protocol";
import { type CompletionItem, type Document, serve } from "@paidia/worker";
import { type Analysis, analyse, bindingsAt, declarationOf } from "./analysis.ts";
import { BINDERS, COMMANDS, type Doc, docOf, FUNCTIONS, KEYWORDS, SORTS } from "./docs.ts";
import { type Engine, loadEngine } from "./engine.ts";
import { lineStarts, offsetOf, positionAt, rangeOf, read, wordAt } from "./reader.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND = { function: 3, variable: 6, class: 7, value: 12, keyword: 14, property: 10 } as const;

interface Location {
  uri: string;
  range: Range;
}

const fence = (code: string) => `\`\`\`smtlib\n${code}\n\`\`\``;

/** How a documented name is written: a function as its theory declares it, `(+ Int Int Int)`. */
const written = (name: string, doc: Doc) =>
  FUNCTIONS.has(name) ? `(${doc.signature})` : doc.signature;

function start(engine: Engine) {
  /** The last analysis of each document, by its text. */
  const known = new Map<string, { text: string; analysis: Analysis }>();
  const analysisOf = ({ uri, text }: Document): Analysis => {
    const last = known.get(uri);
    if (last?.text === text) return last.analysis;
    const analysis = analyse(engine, text);
    known.set(uri, { text, analysis });
    return analysis;
  };

  function hover(document: Document, position: Position): string | null {
    const { text } = document;
    const offset = offsetOf(text, position);
    const word = wordAt(text, offset);
    if (!word) return null;
    const analysis = analysisOf(document);
    const pieces = read(text);
    const inCommand = pieces.some((p) => p.node?.items[0]?.start === word.start);
    if (inCommand) {
      const doc = COMMANDS.get(word.text);
      if (doc) return `${fence(doc.signature)}\n${doc.summary}`;
      const own = analysis.builtins.find((b) => b.kind === "command" && b.name === word.text);
      if (!own) return null;
      return `${fence(`(${own.name}${own.usage ? ` ${own.usage}` : ""})`)}\n${own.description.split("\n")[0] ?? ""}\n\nA command of Z3.`;
    }
    const binding = bindingsAt(text, pieces, offset).find((b) => b.atom.text === word.text);
    if (binding) return `${fence(binding.text)}\nBound by \`${binding.binder}\`.`;
    const declaration = declarationOf(analysis, word.text, offset);
    if (declaration) {
      const { line } = positionAt(lineStarts(text), declaration.atom.start);
      return `${fence(declaration.signature)}\nDeclared on line ${line + 1}.`;
    }
    const doc = docOf(word.text);
    if (doc) return `${fence(written(word.text, doc))}\n${doc.summary}`;
    return analysis.builtins.some((b) => b.kind !== "command" && b.name === word.text)
      ? `${fence(word.text)}\nBuilt into Z3.`
      : null;
  }

  function completion(document: Document, position: Position): CompletionItem[] {
    const { text } = document;
    const offset = offsetOf(text, position);
    const word = wordAt(text, offset);
    const analysis = analysisOf(document);
    const item = (label: string, kind: number, doc?: Doc): CompletionItem => ({
      label,
      kind,
      ...(doc
        ? { detail: doc.signature, documentation: { kind: "markdown", value: doc.summary } }
        : {}),
    });
    if (word?.type === "keyword")
      return [...KEYWORDS].map(([name, doc]) => item(name, KIND.property, doc));

    const at = word?.start ?? offset;
    const before = text.slice(0, at).trimEnd();
    const pieces = read(text);
    const piece = pieces.find((p) => p.start < at && at <= p.end);
    // The first name of a top-level list is a command.
    if (piece?.node && before.length === piece.start + 1)
      return [
        ...[...COMMANDS].map(([name, doc]) => item(name, KIND.keyword, doc)),
        ...analysis.builtins
          .filter((b) => b.kind === "command" && !COMMANDS.has(b.name))
          .map((b) => item(b.name, KIND.keyword, { signature: b.usage, summary: b.description })),
      ];
    if (!piece) return [];

    const items = new Map<string, CompletionItem>();
    const add = (entry: CompletionItem) => {
      if (!items.has(entry.label)) items.set(entry.label, entry);
    };
    for (const { atom, text: detail } of bindingsAt(text, pieces, offset))
      if (atom.start !== word?.start) add({ label: atom.text, kind: KIND.variable, detail });
    for (const { atom, declared, signature } of [...analysis.declarations].reverse())
      if (atom.start !== word?.start && atom.start < offset)
        add({
          label: declared.name,
          kind:
            declared.kind === "sort"
              ? KIND.class
              : declared.domain === ""
                ? KIND.variable
                : KIND.function,
          detail: signature,
          ...(/^[^\s()";|]+$/.test(declared.name) ? {} : { insertText: `|${declared.name}|` }),
        });
    for (const [name, doc] of BINDERS) add(item(name, KIND.keyword, doc));
    for (const [name, doc] of SORTS) add(item(name, KIND.class, doc));
    for (const [name, doc] of FUNCTIONS) add(item(name, KIND.function, doc));
    for (const { kind, name } of analysis.builtins)
      if (kind !== "command") add(item(name, kind === "sort" ? KIND.class : KIND.function));
    return [...items.values()];
  }

  /** Where the name at a place is declared or bound. The text is the last one diagnosed. */
  function definition(params: unknown): Location | null {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const { uri } = textDocument;
    const last = known.get(uri);
    if (!last) return null;
    const { text, analysis } = last;
    const offset = offsetOf(text, position);
    const word = wordAt(text, offset);
    if (!word) return null;
    const target =
      bindingsAt(text, read(text), offset).find((b) => b.atom.text === word.text) ??
      declarationOf(analysis, word.text, offset);
    return target ? { uri, range: rangeOf(lineStarts(text), target.atom) } : null;
  }

  serve({
    name: "z3",
    version: engine.version,
    capabilities: {
      completionProvider: { triggerCharacters: ["(", ":"] },
      definitionProvider: true,
    },
    diagnose: (document) => analysisOf(document).diagnostics,
    hover,
    completion,
    requests: { "textDocument/definition": definition },
  });
}

world.starting(
  fetch("z3.wasm")
    .then((r) => r.arrayBuffer())
    .then(loadEngine)
    .then(start),
);
