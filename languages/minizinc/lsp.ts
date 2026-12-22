/**
 * The language worker of the MiniZinc package: MiniZinc reads the model as the reader types,
 * without its data and without solving it (check.ts). Hover, completion and go to definition know
 * what the model declares (model.ts), MiniZinc's library with the documentation in its sources
 * (library.ts), and the words of the language (docs.ts). The run worker is a separate one (run.ts):
 * a long search never holds the editor.
 */
import type { Position, Range } from "@paidia/protocol";
import { type CompletionItem, type Document, serve } from "@paidia/worker";
import { Checker } from "./check.ts";
import { DOCS } from "./docs.ts";
import type { LibraryDoc, LibraryDocs } from "./library.ts";
import { type Declaration, offsetAt, rangeOf, readModel, tokenAt, tokenize } from "./model.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND = {
  function: 3,
  variable: 6,
  class: 7,
  file: 17,
  keyword: 14,
  member: 20,
  constant: 21,
} as const;
const OF = {
  function: KIND.function,
  variable: KIND.variable,
  parameter: KIND.constant,
  type: KIND.class,
} as const;

const fence = (code: string) => `\`\`\`minizinc\n${code}\n\`\`\``;
const markdown = (value: string) => ({ kind: "markdown" as const, value });

const describe = ({ signature, comment, kind }: Declaration) =>
  `${fence(signature)}\n${comment ? `${comment}\n\n` : ""}A ${kind} of this model.`;
const describeLibrary = ({ signatures, text, include }: LibraryDoc) =>
  `${fence(signatures.join("\n"))}\n${text}${include ? `\n\nIt needs \`include "${include}";\`, or \`globals.mzn\` for all constraints.` : ""}`;

function start(checker: Checker, library: LibraryDocs, version: string) {
  const texts = new Map<string, string>();
  const includes = [
    ...new Set(["globals.mzn", ...Object.values(library).flatMap((d) => d.include ?? [])]),
  ];

  /** What a name of the model means: its declaration, or the enumeration it is a value of. */
  function declarationOf(text: string, name: string): Declaration | undefined {
    const declarations = readModel(text);
    return (
      declarations.find((d) => d.name === name) ??
      declarations.find((d) => d.kind === "type" && d.members.includes(name))
    );
  }

  function hover({ text }: Document, position: Position): string | null {
    const token = tokenAt(tokenize(text), offsetAt(text, position));
    if (token?.kind !== "name") return null;
    const doc = DOCS.get(token.text);
    if (doc) return `${fence(doc.usage)}\n${doc.text}`;
    const own = declarationOf(text, token.text);
    if (own) return describe(own);
    const known = Object.hasOwn(library, token.text) ? library[token.text] : undefined;
    return known ? describeLibrary(known) : null;
  }

  function completion({ text }: Document, position: Position): CompletionItem[] {
    const offset = offsetAt(text, position);
    const tokens = tokenize(text);
    const token = tokens.find((t) => t.start < offset && offset <= t.end);
    if (token?.kind === "string") {
      const before = tokens[tokens.indexOf(token) - 1];
      if (before?.text !== "include") return [];
      const closed = token.text.length > 1 && token.text.endsWith('"');
      const range = rangeOf(text, token.start + 1, closed ? token.end - 1 : token.end);
      return includes.map((name) => ({
        label: name,
        kind: KIND.file,
        filterText: name,
        textEdit: { range, newText: name },
      }));
    }
    if (token?.kind === "comment" || token?.kind === "number") return [];
    const items = new Map<string, CompletionItem>();
    const add = (item: CompletionItem) => {
      if (!items.has(item.label)) items.set(item.label, item);
    };
    for (const declaration of readModel(text)) {
      const { name, kind, signature, members, token: own } = declaration;
      if (own.start <= offset && offset <= own.end) continue;
      add({
        label: name,
        kind: OF[kind],
        detail: signature,
        documentation: markdown(describe(declaration)),
      });
      if (kind === "type")
        for (const member of members) add({ label: member, kind: KIND.member, detail: signature });
    }
    for (const [name, { usage, text: value }] of DOCS)
      add({ label: name, kind: KIND.keyword, detail: usage, documentation: markdown(value) });
    for (const [name, doc] of Object.entries(library))
      add({
        label: name,
        kind: KIND.function,
        detail: doc.signatures[0] ?? name,
        documentation: markdown(describeLibrary(doc)),
      });
    return [...items.values()];
  }

  function definition(params: unknown): { uri: string; range: Range } | null {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const text = texts.get(textDocument.uri);
    if (text === undefined) return null;
    const token = tokenAt(tokenize(text), offsetAt(text, position));
    const own = token?.kind === "name" ? declarationOf(text, token.text) : undefined;
    return own
      ? { uri: textDocument.uri, range: rangeOf(text, own.token.start, own.token.end) }
      : null;
  }

  serve({
    name: "minizinc",
    version,
    capabilities: {
      completionProvider: { triggerCharacters: ['"'] },
      definitionProvider: true,
    },
    diagnose: async ({ uri, text }) => {
      texts.set(uri, text);
      return (await checker.check(text)).map(({ severity, text: message, range }) => ({
        range,
        severity: severity === "error" ? 1 : 2,
        source: "minizinc",
        message,
      }));
    },
    hover,
    completion,
    requests: { "textDocument/definition": definition },
  });
}

const json = <T>(name: string) => fetch(name).then((r) => r.json() as Promise<T>);
world.starting(
  Promise.all([
    fetch("minizinc.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    json<Record<string, string>>("library.json"),
    json<LibraryDocs>("library-docs.json"),
    json<{ version: string }>("config.json"),
  ]).then(([module, library, docs, { version }]) =>
    start(new Checker(module, library), docs, version),
  ),
);
