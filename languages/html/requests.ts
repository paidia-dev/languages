/** What the editor asks beyond hover and completion, the same for `html` and `css`. */
import type { Position, Range } from "@paidia/protocol";
import type { Diagnostic, Requests, TextDocument } from "@paidia/worker";
import type { Answer } from "../answers.ts";

/** What a text that is open answers. */
export interface Open {
  definition(position: Position): Answer<"textDocument/definition">;
  references(position: Position): Answer<"textDocument/references">;
  highlights(position: Position): Answer<"textDocument/documentHighlight">;
  prepareRename(position: Position): Range | null;
  rename(position: Position, name: string): Answer<"textDocument/rename">;
  folding(): Answer<"textDocument/foldingRange">;
  actions(range: Range, diagnostics: Diagnostic[]): Answer<"textDocument/codeAction">;
  format(
    range: Range | undefined,
    tabSize: number,
    insertSpaces: boolean,
  ): Answer<"textDocument/formatting">;
}

/** What the handlers do not say of themselves. */
export const CAPABILITIES = { codeActionProvider: { codeActionKinds: ["quickfix"] } };

/** Reads a document once for all that is asked of it. */
export function reader<T>(read: (document: TextDocument) => T): (document: TextDocument) => T {
  let last: { of: TextDocument; value: T } | undefined;
  return (of) => {
    // Each request gets an object of its own for the same document.
    if (last?.of.uri !== of.uri || last.of.text !== of.text || last.of.files !== of.files)
      last = { of, value: read(of) };
    return last.value;
  };
}

export const editorRequests = (open: (document: TextDocument) => Open): Requests => ({
  "textDocument/definition": ({ position }, _signal, document) =>
    open(document).definition(position),
  "textDocument/references": ({ position }, _signal, document) =>
    open(document).references(position),
  "textDocument/documentHighlight": ({ position }, _signal, document) =>
    open(document).highlights(position),
  "textDocument/prepareRename": ({ position }, _signal, document) =>
    open(document).prepareRename(position),
  "textDocument/rename": ({ position, newName }, _signal, document) =>
    open(document).rename(position, newName),
  "textDocument/foldingRange": (_params, _signal, document) => open(document).folding(),
  "textDocument/codeAction": ({ range, context }, _signal, document) =>
    open(document).actions(range, context.diagnostics),
  "textDocument/rangeFormatting": ({ range, options }, _signal, document) =>
    open(document).format(range, options.tabSize, options.insertSpaces),
  // The reader's part alone: an edit in a hidden line would refuse the whole.
  "textDocument/formatting": ({ options }, _signal, document) => {
    const { text, codeStart, codeEnd } = document;
    const all = codeStart === 0 && codeEnd === text.length;
    const code = { start: placeOf(text, codeStart), end: placeOf(text, codeEnd) };
    return open(document).format(all ? undefined : code, options.tabSize, options.insertSpaces);
  },
});

function placeOf(text: string, offset: number): Position {
  const lines = text.slice(0, offset).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
}
