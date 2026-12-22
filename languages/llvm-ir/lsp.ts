/**
 * The language worker of the LLVM IR package. LLVM's reader, verifier and lint (reader.ts) check
 * the text after each change: the diagnostics are theirs, with a few of this package's
 * (messages.ts). Hover, completion and the places of names are in editor.ts and text.ts.
 *
 * It never runs the program: that is the other worker (run.ts), which a program that never ends
 * restarts without the editor.
 */
import type { Position, Range } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { completion, hover } from "./editor.ts";
import { type Finding, findings } from "./messages.ts";
import { type Checked, loadReader, type Reader } from "./reader.ts";
import type { Reference } from "./reference.ts";
import { type Definition, definitions, Source, usesOf, visible, wordAt } from "./text.ts";

const { playground } = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
};

/** What is known of an open document. */
interface Known {
  text: string;
  checked: Checked;
  found: (Finding & { range: Range })[];
}

const touches = (a: Range, b: Range) => {
  const before = (p: Position, q: Position) =>
    p.line < q.line || (p.line === q.line && p.character < q.character);
  return !before(a.end, b.start) && !before(b.end, a.start);
};

const diagnostic = ({ severity, message, range }: Finding & { range: Range }) => ({
  severity,
  message,
  range,
  source: "llvm",
});

function language(reader: Reader, reference: Reference) {
  const documents = new Map<string, Known>();
  /** The last check of a text that could be read: its types hold while the text has an error. */
  const lastRead = new Map<string, Checked>();
  const typesOf = (uri: string) => lastRead.get(uri) ?? { problems: [] };

  /** The definition of the name at a place, and the text it is in. */
  const named = (params: unknown): { text: string; found?: Definition } => {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const text = documents.get(textDocument.uri)?.text ?? "";
    const word = wordAt(text, position);
    const found = visible(definitions(text), position.line).find((d) => d.name === word?.name);
    return { text, ...(found ? { found } : {}) };
  };
  const uriOf = (params: unknown) => (params as { textDocument: { uri: string } }).textDocument.uri;

  serve({
    name: "llvm-ir",
    capabilities: {
      completionProvider: { triggerCharacters: ["%", "@", "#", "!", "."] },
      definitionProvider: true,
      referencesProvider: true,
      documentHighlightProvider: true,
      codeActionProvider: { codeActionKinds: ["quickfix"] },
    },
    diagnose: ({ uri, text }) => {
      const source = new Source(text);
      const checked = reader.check(source.text);
      const found = findings(source, checked).map((finding) => ({
        ...finding,
        range: finding.range ?? source.whole(0),
      }));
      documents.set(uri, { text, checked, found });
      if (checked.functions) lastRead.set(uri, checked);
      return found.map(diagnostic);
    },
    hover: ({ uri, text }, position) => hover(text, position, reference, typesOf(uri)),
    completion: ({ uri, text }, position) => completion(text, position, reference, typesOf(uri)),
    requests: {
      "textDocument/definition": (params) => {
        const { found } = named(params);
        return found ? { uri: uriOf(params), range: found.range } : null;
      },
      "textDocument/references": (params) => {
        const { text, found } = named(params);
        const uri = uriOf(params);
        return found ? usesOf(text, found).map((range) => ({ uri, range })) : null;
      },
      "textDocument/documentHighlight": (params) => {
        const { text, found } = named(params);
        return found ? usesOf(text, found).map((range) => ({ range })) : null;
      },
      "textDocument/codeAction": (params) => {
        const { range } = params as { range: Range };
        const uri = uriOf(params);
        const all = documents.get(uri)?.found ?? [];
        const fixable = all.flatMap((f) => (f.fix ? [{ ...f, fix: f.fix }] : []));
        const actions = fixable
          .filter((f) => touches(f.range, range) || touches(f.fix.range, range))
          .map((f) => ({
            title: f.fix.title,
            kind: "quickfix",
            diagnostics: [diagnostic(f)],
            edit: {
              changes: { [uri]: [{ range: f.fix.range, newText: f.fix.newText }] },
            },
          }));
        const pointers = fixable.filter((f) => f.pointer);
        if (pointers.length < 2 || !pointers.some((f) => touches(f.range, range))) return actions;
        const changes = pointers.map(({ fix }) => ({ range: fix.range, newText: fix.newText }));
        return [
          ...actions,
          {
            title: "Write every pointer type as `ptr`",
            kind: "quickfix",
            diagnostics: pointers.map(diagnostic),
            edit: { changes: { [uri]: changes } },
          },
        ];
      },
    },
  });
}

playground.starting(
  Promise.all([
    loadReader(),
    fetch("reference.json").then((response) => response.json() as Promise<Reference>),
  ]).then(([reader, reference]) => language(reader, reference)),
);
