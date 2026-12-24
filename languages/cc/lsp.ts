/**
 * The language worker of the C and C++ packages where the browser cannot run clangd (./clangd.ts):
 * clang itself on the document (./toolchain.ts).
 * Its errors and warnings with their notes, and the edits it proposes as code actions; and from
 * its code completion (./completion.ts) the completions, the signatures of a call and, for a
 * hover, how a name is declared.
 *
 * clang runs to its end and nothing interrupts it, so a change waits for the next before a check,
 * and one request runs at a time.
 */
import type { Position, Range } from "@paidia/protocol";
import { type TextDocument, serve } from "@paidia/worker";
import {
  argumentStart,
  candidates,
  completeAt,
  declaration,
  items,
  signatures,
  wordAt,
} from "./completion.ts";
import { type Fix, type Found, parse, READABLE, stopped } from "./diagnostics.ts";
import { MAIN, Source } from "./source.ts";
import type { Toolchain } from "./toolchain.ts";
import { type Config, start } from "./worker.ts";

const DEBOUNCE_MS = 250;

const touches = (a: Range, b: Range) => {
  const before = (p: Position, q: Position) =>
    p.line < q.line || (p.line === q.line && p.character < q.character);
  return !before(a.end, b.start) && !before(b.end, a.start);
};

function language(toolchain: Toolchain, { id, version }: Config) {
  const documents = new Map<string, TextDocument>();
  const checked = new Map<string, { document: TextDocument; found: Found[] }>();

  /** What clang completes at a place of the document. */
  const complete = async (document: TextDocument, at: Position) => {
    const source = new Source(id, document.text);
    const { stdout } = await toolchain.exclusive(() =>
      toolchain.compile(source, ["-fsyntax-only"], completeAt(MAIN[id], source.place(at))),
    );
    return stdout;
  };

  const check = async (document: TextDocument) => {
    documents.set(document.uri, document);
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
    return toolchain.exclusive(async () => {
      // The host has a newer text: that one is checked.
      if (documents.get(document.uri) !== document) return [];
      const source = new Source(id, document.text);
      const ran = await toolchain.compile(source, ["-fsyntax-only"], READABLE);
      if (ran.stopped) return [stopped(ran.stopped, document.text)];
      const found = parse(ran.stderr, source);
      checked.set(document.uri, { document, found });
      return found.map(({ fixes: _, ...diagnostic }) => diagnostic);
    });
  };

  const documentOf = (params: unknown) =>
    documents.get((params as { textDocument: { uri: string } }).textDocument.uri);

  serve({
    name: id,
    version,
    capabilities: {
      completionProvider: { triggerCharacters: [".", ">", ":", "<", '"', "/"] },
      signatureHelpProvider: { triggerCharacters: ["(", ","], retriggerCharacters: [")"] },
      codeActionProvider: { codeActionKinds: ["quickfix"] },
    },
    diagnose: check,

    completion: async (document, position) => {
      const line = document.text.split(/\r\n|\r|\n/)[position.line] ?? "";
      const before = line.slice(0, position.character);
      // After `x > `, `a ? b : ` and `x < ` there is nothing to complete yet.
      if (
        /(?<!-)>$|(?<!:):$|<$|\/$|"$/.test(before) &&
        !/^\s*#\s*include\s*[<"][^>"]*$/.test(before)
      )
        return [];
      const { start, member } = wordAt(line, position.character);
      const stdout = await complete(document, { ...position, character: start });
      return items(candidates(stdout, member), before.slice(start), member);
    },

    hover: async (document, position) => {
      const line = document.text.split(/\r\n|\r|\n/)[position.line] ?? "";
      const { start, word, member } = wordAt(line, position.character);
      if (word === "" || /^\s*#/.test(line)) return null;
      const stdout = await complete(document, { ...position, character: start });
      return declaration(candidates(stdout, member), word, id);
    },

    requests: {
      "textDocument/signatureHelp": async (params) => {
        const document = documentOf(params);
        if (!document) return null;
        const at = argumentStart(
          document.text.split(/\r\n|\r|\n/),
          (params as { position: Position }).position,
        );
        return at ? signatures(await complete(document, at)) : null;
      },

      "textDocument/codeAction": (params) => {
        const { range } = params as { range: Range };
        const document = documentOf(params);
        const last = document && checked.get(document.uri);
        if (!last || last.document !== document) return [];
        return last.found
          .filter((d) => touches(d.range, range))
          .flatMap(({ fixes, ...diagnostic }) =>
            fixes.map(({ title, edits }: Fix) => ({
              title,
              kind: "quickfix",
              diagnostics: [diagnostic],
              edit: { changes: { [document.uri]: edits } },
            })),
          );
      },
    },
  });
}

start(language);
