/**
 * What the JavaScript editor asks TypeScript's language service beside diagnostics, hover and
 * completion: definitions (also in the files beside the code, and in the declaration files, whose text the page then asks for),
 * references, rename, signature help, inlay hints, quick fixes and formatting.
 */
import { offsetAt, positionAt } from "@paidia/protocol";
import type { Diagnostic, Requests, TextDocument } from "@paidia/worker";
import type * as TS from "typescript";
import { fileAt } from "../beside.ts";
import { CONTENT, libraryPath, libraryUri } from "../library-text.ts";
import { isName } from "./names.ts";

/**
 * What the editor shows as inlay hints, with no setting of the reader's: the names of
 * parameters at literal arguments (`greet(name: "x")`), the types a declaration leaves
 * inferred (variables, properties, parameters of a callback, return types) and enum
 * values. Hints that only repeat what is written beside them stay out: an argument that
 * is the parameter's name, a variable named as its type.
 */
const HINTS: TS.UserPreferences = {
  includeInlayParameterNameHints: "literals",
  includeInlayParameterNameHintsWhenArgumentMatchesName: false,
  includeInlayFunctionParameterTypeHints: true,
  includeInlayVariableTypeHints: true,
  includeInlayVariableTypeHintsWhenTypeMatchesName: false,
  includeInlayPropertyDeclarationTypeHints: true,
  includeInlayFunctionLikeReturnTypeHints: true,
  includeInlayEnumMemberValueHints: true,
};

/** A renamed import or shorthand property keeps the name it has elsewhere: `{ a: b }`. */
const RENAME: TS.UserPreferences = { providePrefixAndSuffixTextForRename: true };

/** The fix that hides an error, with `// @ts-ignore`. */
const SILENCE = "disableJsDiagnostics";

/** Every file but the reader's documents is below it. */
const ROOT = "file:///";

/** TypeScript, its service, and the files that it sees. */
export interface Service {
  readonly ts: typeof TS;
  readonly service: TS.LanguageService;
  /** The same with the types checked, which knows a fix for more. */
  readonly typed: TS.LanguageService;
  /** Makes the service see the document's current text; its file name. */
  sync(document: TextDocument): string;
  /** The text of a file that is no document of the reader's. */
  library(name: string): string | undefined;
}

export function requests({ ts, service, typed, sync, library }: Service): Requests {
  const rangeIn = (text: string, { start, length }: TS.TextSpan) => ({
    start: positionAt(text, start),
    end: positionAt(text, start + length),
  });
  const markdown = (parts: TS.SymbolDisplayPart[] | undefined) => {
    const value = ts.displayPartsToString(parts);
    return value === "" ? {} : { documentation: { kind: "markdown" as const, value } };
  };

  /** The places in the document that a new name at `offset` changes, if it can have one. */
  const renamed = (name: string, offset: number) => {
    const info = service.getRenameInfo(name, offset, RENAME);
    if (!info.canRename) return undefined;
    const places = service.findRenameLocations(name, offset, false, false, RENAME) ?? [];
    // A name that a library declares stays as it is.
    return places.some((place) => place.fileName !== name)
      ? undefined
      : { span: info.triggerSpan, places };
  };

  return {
    "textDocument/definition": ({ position }, _, document) => {
      const name = sync(document);
      const found = service.getDefinitionAtPosition(name, offsetAt(document.text, position)) ?? [];
      return found.flatMap(({ fileName, textSpan }) => {
        if (fileName === name)
          return [{ uri: document.uri, range: rangeIn(document.text, textSpan) }];
        const file = fileAt(document, name, fileName);
        if (file) return [{ uri: file.uri, range: rangeIn(file.text, textSpan) }];
        const uri = libraryUri(ROOT + fileName.slice(1), ROOT);
        const text = library(fileName);
        return uri === undefined || text === undefined
          ? []
          : [{ uri, range: rangeIn(text, textSpan) }];
      });
    },
    [CONTENT]: ({ uri }) => {
      const path = libraryPath(uri);
      const text = path === undefined ? undefined : library(`/${path}`);
      return text === undefined ? null : { text };
    },
    "textDocument/references": ({ position, context }, _, document) => {
      const name = sync(document);
      const offset = offsetAt(document.text, position);
      return (service.findReferences(name, offset) ?? []).flatMap(({ definition, references }) =>
        references
          .filter(
            ({ fileName, textSpan }) =>
              fileName === name &&
              (context.includeDeclaration ||
                definition.fileName !== name ||
                definition.textSpan.start !== textSpan.start),
          )
          .map(({ textSpan }) => ({ uri: document.uri, range: rangeIn(document.text, textSpan) })),
      );
    },
    "textDocument/prepareRename": ({ position }, _, document) => {
      const found = renamed(sync(document), offsetAt(document.text, position));
      return found ? rangeIn(document.text, found.span) : null;
    },
    "textDocument/rename": ({ position, newName }, _, document) => {
      const found = renamed(sync(document), offsetAt(document.text, position));
      if (!found) return null;
      const { start, length } = found.span;
      if (!isName(newName, document.text.slice(start, start + length))) return null;
      const edits = found.places.map(({ textSpan, prefixText = "", suffixText = "" }) => ({
        range: rangeIn(document.text, textSpan),
        newText: prefixText + newName + suffixText,
      }));
      return { changes: { [document.uri]: edits } };
    },
    "textDocument/signatureHelp": ({ position }, _, document) => {
      const name = sync(document);
      const help = service.getSignatureHelpItems(name, offsetAt(document.text, position), {});
      if (!help) return null;
      return {
        activeSignature: help.selectedItemIndex,
        activeParameter: help.argumentIndex,
        signatures: help.items.map((item) => {
          let label = ts.displayPartsToString(item.prefixDisplayParts);
          const separator = ts.displayPartsToString(item.separatorDisplayParts);
          const parameters = item.parameters.map((parameter, i) => {
            if (i > 0) label += separator;
            const start = label.length;
            label += ts.displayPartsToString(parameter.displayParts);
            const place: [number, number] = [start, label.length];
            return { label: place, ...markdown(parameter.documentation) };
          });
          label += ts.displayPartsToString(item.suffixDisplayParts);
          return {
            label,
            parameters,
            ...markdown(item.documentation),
          };
        }),
      };
    },
    "textDocument/inlayHint": ({ range }, _, document) => {
      const { text } = document;
      const start = offsetAt(text, range.start);
      const length = Math.max(0, offsetAt(text, range.end) - start);
      return service.provideInlayHints(sync(document), { start, length }, HINTS).map((hint) => ({
        position: positionAt(text, hint.position),
        label: hint.displayParts?.map((part) => part.text).join("") ?? hint.text,
        ...(hint.kind === ts.InlayHintKind.Type
          ? { kind: 1 as const }
          : hint.kind === ts.InlayHintKind.Parameter
            ? { kind: 2 as const }
            : {}),
        paddingLeft: hint.whitespaceBefore === true,
        paddingRight: hint.whitespaceAfter === true,
      }));
    },
    "textDocument/codeAction": ({ context }, _, document) => {
      const name = sync(document);
      const layout = { ...ts.getDefaultFormatCodeSettings("\n"), indentSize: 2 };
      const told: readonly Diagnostic[] = context.diagnostics;
      return told.flatMap((diagnostic) => {
        const { code, range } = diagnostic;
        if (typeof code !== "number") return [];
        const start = offsetAt(document.text, range.start);
        const end = offsetAt(document.text, range.end);
        const fixes = typed.getCodeFixesAtPosition(name, start, end, [code], layout, {});
        return fixes.flatMap(({ fixName, description: title, changes }) => {
          if (fixName === SILENCE || changes.some(({ fileName }) => fileName !== name)) return [];
          const edits = changes.flatMap(({ textChanges }) =>
            textChanges.map(({ span, newText }) => ({
              range: rangeIn(document.text, span),
              newText,
            })),
          );
          const edit = { changes: { [document.uri]: edits } };
          return [{ title, kind: "quickfix", diagnostics: [diagnostic], edit }];
        });
      });
    },
    "textDocument/formatting": ({ options }, _, document) =>
      service
        .getFormattingEditsForDocument(sync(document), {
          ...ts.getDefaultFormatCodeSettings("\n"),
          indentSize: options.tabSize,
          tabSize: options.tabSize,
          convertTabsToSpaces: options.insertSpaces,
        })
        .map(({ span, newText }) => ({ range: rangeIn(document.text, span), newText })),
  };
}
