/**
 * The language-server worker of the Idris 2 package: idris2-lsp in the compiler (./compiler.ts)
 * answers for diagnostics, hover, definitions, colours and code actions (case split, proof
 * search, missing cases, a lemma of a hole). Completion offers the names in scope, asked once
 * for each set of imports, so that it has them while the text is broken.
 *
 * A check is synchronous, and a keystroke sends a change: diagnostics wait a moment and give up
 * when a newer version has arrived by then, so that typing does not queue a check per key.
 */
import type { Position, Range } from "@paidia/protocol";
import { type CompletionItem, type Document, serve } from "@paidia/worker";
import { Compiler, type NameInScope } from "./compiler.ts";
import { quotePlaces } from "./convert.ts";
import { loadParts } from "./parts.ts";
import {
  isOperator,
  KEYWORDS,
  moduleName,
  namesIn,
  offsetOf,
  touches,
  utf16Range,
  withoutComments,
} from "./text.ts";

/** The colours, by the numbers of idris2-lsp's `encodeDecorAsNum`. */
const TOKEN_TYPES = [
  "type",
  "function",
  "enumMember",
  "variable",
  "keyword",
  "namespace",
  "function",
  "namespace",
  "comment",
];

interface Action {
  title: string;
  kind?: string;
  diagnostics?: { range: Range }[];
  isPreferred?: boolean;
  edit?: { changes?: Record<string, { range: Range; newText: string }[]> };
}

interface AtDocument {
  textDocument: { uri: string };
  position: Position;
  range: Range;
}

const importsIn = (text: string): string =>
  (withoutComments(text).match(/^import[ \t].*$/gm) ?? []).map((line) => line.trim()).join("\n");

/** A fenced block of Markdown that holds `text` whatever its backticks. */
function fenced(text: string, language = ""): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${text}\n${fence}`;
}

function start(compiler: Compiler) {
  const documents = new Map<string, Document>();
  /** The names that each set of imports brings: none if one of them is wrong. */
  const scopes = new Map<string, NameInScope[]>();
  /** The names each document had last. */
  const last = new Map<string, NameInScope[]>();

  /** The names of a text's imports; loads the text if it is not the one that is loaded. */
  const imported = (text: string): NameInScope[] => {
    const imports = importsIn(text);
    const known = scopes.get(imports);
    if (known) return known;
    compiler.check(text);
    let names = compiler.names();
    // A text that does not parse brings no imports.
    if (names.length === 0) {
      compiler.check(`module Main\n${imports}\n`);
      names = compiler.names();
    }
    scopes.set(imports, names);
    return names;
  };

  /** The names in scope; while an import is wrong the ones before, or those of every module. */
  const scopeOf = ({ uri, text }: Document): NameInScope[] => {
    const names = imported(text);
    if (names.length === 0) return last.get(uri) ?? imported("module Main\n");
    last.set(uri, names);
    return names;
  };

  /** A question of the editor's about its document, once that is loaded. */
  const ask = async (method: string, params: unknown, more?: object) => {
    await compiler.ready();
    const { textDocument, position, range } = params as AtDocument;
    const document = documents.get(textDocument.uri);
    if (document === undefined) return { text: "", answer: null };
    compiler.check(document.text);
    return { text: document.text, answer: compiler.ask(method, { position, range }, more) };
  };

  /** Ranges of the compiler's as ranges of the open document; none for another file's. */
  const located = (text: string, uri: string, answer: unknown) =>
    [answer].flat().flatMap((place) => {
      const { uri: file, range } = (place ?? {}) as { uri?: string; range?: Range };
      if (range === undefined || (file !== undefined && file !== compiler.uri)) return [];
      return [{ ...(file !== undefined && { uri }), range: utf16Range(text, range) }];
    });

  serve({
    name: "idris2-lsp",
    version: "0.8.0",
    capabilities: {
      completionProvider: { triggerCharacters: ["."] },
      definitionProvider: true,
      documentHighlightProvider: true,
      signatureHelpProvider: { triggerCharacters: [" "] },
      codeActionProvider: true,
      semanticTokensProvider: {
        legend: { tokenTypes: TOKEN_TYPES, tokenModifiers: [] },
        full: true,
      },
    },

    diagnose: async (document) => {
      documents.set(document.uri, document);
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (documents.get(document.uri)?.version !== document.version) return [];
      await compiler.ready();
      const found = compiler.check(document.text);
      // The names in scope before the reader waits for them.
      setTimeout(() => {
        // Without them, the next completion asks for them.
        compiler
          .ready()
          .then(() => scopeOf(document))
          .catch(() => {});
      }, 0);
      const module = moduleName(document.text);
      return found.map((diagnostic) => ({
        ...diagnostic,
        message: quotePlaces(diagnostic.message, module, document.text),
      }));
    },

    hover: async (document, position) => {
      const { text } = document;
      await compiler.ready();
      compiler.check(text);
      const answer = compiler.ask("textDocument/hover", { position }) as {
        contents?: { value?: string };
      } | null;
      const at = offsetOf(text, position);
      const under = namesIn(text).find(({ from, to }) => from <= at && at <= to)?.name;
      const word = /[a-z]+$/.exec(text.slice(0, at))?.[0] ?? "";
      const rest = /^[a-z]*/.exec(text.slice(at))?.[0] ?? "";
      const type = answer?.contents?.value ?? "";
      // A name of a module has documentation, and a keyword; a hole and a variable have none.
      const asked =
        under === undefined && KEYWORDS.includes(word + rest) && withoutComments(text)[at] !== " "
          ? word + rest
          : /^```idris\n[^\s:]+\.\S+ :/.test(type)
            ? under
            : undefined;
      if (asked !== undefined) {
        const documentation = compiler.interpret(
          `:doc ${isOperator(asked) ? `(${asked})` : asked}`,
        );
        if (documentation.ok && documentation.text !== "")
          return fenced(documentation.text.trimEnd());
      }
      if (type !== "") return type;
      // Without its imports the compiler knows no name of the text.
      const known =
        compiler.names().length === 0 &&
        scopeOf(document).find(({ name }) => name === under || name === `(${under})`);
      return known ? fenced(`${known.module}.${known.name} : ${known.type}`, "idris") : null;
    },

    completion: async (document, position): Promise<CompletionItem[]> => {
      const { text } = document;
      await compiler.ready();
      const line = text.split("\n")[position.line]?.slice(0, position.character) ?? "";
      if (/^import[ \t]+(public[ \t]+)?[\w.]*$/.test(line))
        return compiler.modules.map((label) => ({ label, kind: 9 }));
      const names = new Map<string, CompletionItem>();
      const KINDS = { constructor: 4, type: 7, function: 3 };
      for (const { name, module, sort, type } of scopeOf(document))
        if (!names.has(name))
          names.set(name, {
            label: name.replace(/^\((.*)\)$/, "$1"),
            kind: KINDS[sort],
            detail: type.replace(/\s+/g, " "),
            documentation: module,
          });
      const typed = offsetOf(text, position);
      for (const { name, from, to } of namesIn(text))
        if (!names.has(name) && !(from <= typed && typed <= to))
          names.set(name, { label: name, kind: 6 });
      return [...KEYWORDS.map((label) => ({ label, kind: 14 })), ...names.values()];
    },

    requests: {
      "textDocument/definition": async (params) => {
        const { uri } = (params as AtDocument).textDocument;
        const { text, answer } = await ask("textDocument/definition", params);
        return located(text, uri, answer)[0] ?? null;
      },

      "textDocument/documentHighlight": async (params) => {
        const { text, answer } = await ask("textDocument/documentHighlight", params);
        return located(text, "", answer);
      },

      "textDocument/signatureHelp": async (params) =>
        (await ask("textDocument/signatureHelp", params)).answer,

      // LSP's relative encoding, from characters to UTF-16 units.
      "textDocument/semanticTokens/full": async (params) => {
        const { text, answer } = await ask("textDocument/semanticTokens/full", params);
        const { data = [] } = (answer ?? {}) as { data?: number[] };
        const converted: number[] = [];
        let line = 0;
        let character = 0;
        let last = { line: 0, character: 0 };
        for (let i = 0; i + 4 < data.length; i += 5) {
          const [down = 0, right = 0, length = 0, type = 0] = data.slice(i, i + 4);
          line += down;
          character = down === 0 ? character + right : right;
          const { start, end } = utf16Range(text, {
            start: { line, character },
            end: { line, character: character + length },
          });
          converted.push(
            start.line - last.line,
            start.line === last.line ? start.character - last.character : start.character,
            end.character - start.character,
            type,
            0,
          );
          last = start;
        }
        return { data: converted };
      },

      "textDocument/codeAction": async (params) => {
        const { range, textDocument } = params as AtDocument;
        const { text, answer } = await ask("textDocument/codeAction", params, {
          context: { diagnostics: [] },
        });
        return ((answer ?? []) as Action[])
          .map((action) => ({
            title: action.title.replace(/^QuickFix: /, "").replace("?Main.", "?"),
            ...(action.kind && { kind: action.kind }),
            ...(action.isPreferred && { isPreferred: true }),
            for: (action.diagnostics ?? []).map((d) => utf16Range(text, d.range)),
            edits: (action.edit?.changes?.[compiler.uri] ?? []).map((edit) => ({
              range: utf16Range(text, edit.range),
              newText: edit.newText,
            })),
          }))
          .filter(
            (action) =>
              action.edits.length > 0 &&
              // The server gives the fixes of the whole document.
              (action.for.length === 0 || action.for.some((place) => touches(place, range))),
          )
          .map(({ for: _, edits, ...action }) => ({
            ...action,
            edit: { changes: { [textDocument.uri]: edits } },
          }));
      },
    },
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
importScripts("chez.js");
world.starting(Compiler.load(loadParts()).then(start));
