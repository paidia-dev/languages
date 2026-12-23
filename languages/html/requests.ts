/** What the editor asks beyond hover and completion, the same for `html` and `css`. */
import type { Position, Range } from "@paidia/protocol";
import type { Diagnostic, Document } from "@paidia/worker";

/** What a text that is open answers. */
export interface Open {
  definition(position: Position): unknown;
  references(position: Position): unknown;
  highlights(position: Position): unknown;
  prepareRename(position: Position): Range | null;
  rename(position: Position, name: string): unknown;
  folding(): unknown;
  actions(range: Range, diagnostics: Diagnostic[]): unknown;
  format(range: Range | undefined, tabSize: number, insertSpaces: boolean): unknown;
}

/** The server's capabilities for them. */
export const CAPABILITIES = {
  definitionProvider: true,
  referencesProvider: true,
  documentHighlightProvider: true,
  foldingRangeProvider: true,
  renameProvider: { prepareProvider: true },
  codeActionProvider: { codeActionKinds: ["quickfix"] },
  documentFormattingProvider: true,
  documentRangeFormattingProvider: true,
};

interface Params {
  position: Position;
  range: Range;
  newName: string;
  context: { diagnostics: Diagnostic[] };
  options: { tabSize: number; insertSpaces: boolean };
}

/** Reads a document once for all that is asked of it. */
export function reader<T>(read: (document: Document) => T): (document: Document) => T {
  let last: { of: Document; value: T } | undefined;
  return (of) => {
    // Each request gets an object of its own for the same document.
    if (last?.of.uri !== of.uri || last.of.text !== of.text || last.of.files !== of.files)
      last = { of, value: read(of) };
    return last.value;
  };
}

export function editorRequests(open: (document: Document) => Open) {
  const answer =
    (ask: (open: Open, params: Params, document: Document) => unknown) =>
    (params: unknown, _signal: AbortSignal, document: Document | undefined) =>
      document ? (ask(open(document), params as Params, document) ?? null) : null;
  return {
    "textDocument/definition": answer((it, { position }) => it.definition(position)),
    "textDocument/references": answer((it, { position }) => it.references(position)),
    "textDocument/documentHighlight": answer((it, { position }) => it.highlights(position)),
    "textDocument/prepareRename": answer((it, { position }) => it.prepareRename(position)),
    "textDocument/rename": answer((it, { position, newName }) => it.rename(position, newName)),
    "textDocument/foldingRange": answer((it) => it.folding()),
    "textDocument/codeAction": answer((it, { range, context }) =>
      it.actions(range, context.diagnostics),
    ),
    "textDocument/rangeFormatting": answer((it, { range, options }) =>
      it.format(range, options.tabSize, options.insertSpaces),
    ),
    // The reader's part alone: an edit in a hidden line would refuse the whole.
    "textDocument/formatting": answer((it, { options }, { text, codeStart, codeEnd }) =>
      it.format(
        codeStart === 0 && codeEnd === text.length
          ? undefined
          : { start: placeOf(text, codeStart), end: placeOf(text, codeEnd) },
        options.tabSize,
        options.insertSpaces,
      ),
    ),
  };
}

function placeOf(text: string, offset: number): Position {
  const lines = text.slice(0, offset).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
}
