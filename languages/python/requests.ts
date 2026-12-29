/**
 * What the Python editor asks ty beside diagnostics, hover, completion and colours: definitions
 * (also in the standard library's stubs and the site's packages, whose text the page then asks
 * for), references, rename, signature help, inlay hints and quick fixes, such as the import that a
 * name needs; and Ruff's formatter, which ty's WebAssembly build holds.
 */
import { positionAt, type Range } from "@paidia/protocol";
import type { Diagnostic, Position, Requests, TextDocument } from "@paidia/worker";
import { fileAt } from "../beside.ts";
import { CONTENT, libraryPath, libraryUri } from "../library-text.ts";
import type { Handle, TyModule, TyPosition, TyRange, Workspace } from "./ty.ts";

/** What ty names a file of its own by: `vendored://stdlib/builtins.pyi`. */
const VENDORED = "vendored://";

const KEYWORDS = new Set(
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(
    " ",
  ),
);
const isName = (name: string) =>
  /^[\p{XID_Start}_]\p{XID_Continue}*$/u.test(name) && !KEYWORDS.has(name);

export interface Project {
  readonly ty: TyModule;
  readonly workspace: Workspace;
  /** The document's file in ty's project, with its current text, and the path of that file. */
  open(document: TextDocument): { handle: Handle; path: string };
  /** The text of a file of the site's packages, by its path in ty's project. */
  sitePackage(path: string): string | undefined;
}

/** A place of ty's, whose lines and columns begin at 1, as LSP's. */
const position = ({ line, column }: TyPosition): Position => ({
  line: line - 1,
  character: column - 1,
});
export const rangeOf = ({ start, end }: TyRange) => ({
  start: position(start),
  end: position(end),
});

/** A diagnostic of a document: its place and its kind. */
const keyOf = ({ start, end }: Range, code: unknown) =>
  [start.line, start.character, end.line, end.character, code].join(" ");

export function requests({ ty, workspace, open, sitePackage }: Project): Requests {
  const at = ({ line, character }: Position) => new ty.Position(line + 1, character + 1);
  const markdown = (value: string | undefined) =>
    value === undefined ? {} : { documentation: { kind: "markdown" as const, value } };

  /** The page's address of a file of ty's project that is no document. */
  const outside = (path: string) =>
    path.startsWith(VENDORED)
      ? libraryUri(path, VENDORED)
      : sitePackage(path) === undefined
        ? undefined
        : libraryUri(path, "/");
  const content = (path: string): string | undefined => {
    const text = sitePackage(`/${path}`);
    if (text !== undefined) return text;
    try {
      return workspace.sourceText(workspace.getVendoredFile(path));
    } catch {
      // ty has no such file.
      return undefined;
    }
  };

  /** What a new name changes; nothing if it reaches a file that is not the document. */
  const renamed = (document: TextDocument, place: Position, name: string) => {
    const { handle, path } = open(document);
    if (workspace.prepareRename(handle, at(place)) === undefined) return undefined;
    const edits = workspace.rename(handle, at(place), name);
    return edits.some((edit) => edit.path !== path) ? undefined : edits;
  };

  return {
    "textDocument/definition": (params, _, document) => {
      const { handle, path } = open(document);
      return workspace.gotoDefinition(handle, at(params.position)).flatMap((link) => {
        const uri =
          link.path === path
            ? document.uri
            : (fileAt(document, path, link.path)?.uri ?? outside(link.path));
        const range = rangeOf(link.selection_range ?? link.full_range);
        return uri === undefined ? [] : [{ uri, range }];
      });
    },
    [CONTENT]: ({ uri }) => {
      const path = libraryPath(uri);
      const text = path === undefined ? undefined : content(path);
      return text === undefined ? null : { text };
    },
    "textDocument/references": (params, _, document) => {
      const { handle, path } = open(document);
      const key = (range: TyRange) => `${range.start.line}:${range.start.column}`;
      const places = (links: ReturnType<Workspace["gotoReferences"]>) =>
        links.filter((l) => l.path === path).map((l) => l.selection_range ?? l.full_range);
      const declared = params.context.includeDeclaration
        ? new Set<string>()
        : new Set(places(workspace.gotoDefinition(handle, at(params.position))).map(key));
      return places(workspace.gotoReferences(handle, at(params.position)))
        .filter((range) => !declared.has(key(range)))
        .map((range) => ({ uri: document.uri, range: rangeOf(range) }));
    },
    "textDocument/prepareRename": (params, _, document) => {
      if (renamed(document, params.position, "name") === undefined) return null;
      const range = workspace.prepareRename(open(document).handle, at(params.position));
      return range ? rangeOf(range) : null;
    },
    "textDocument/rename": (params, _, document) => {
      const edits = renamed(document, params.position, params.newName);
      if (edits === undefined || !isName(params.newName)) return null;
      const changes = edits.map((e) => ({ range: rangeOf(e.range), newText: e.new_text }));
      return { changes: { [document.uri]: changes } };
    },
    "textDocument/signatureHelp": (params, _, document) => {
      const help = workspace.signatureHelp(open(document).handle, at(params.position));
      if (help === undefined) return null;
      return {
        activeSignature: help.active_signature ?? 0,
        signatures: help.signatures.map((signature) => ({
          // What ty does not know, it says too.
          label: signature.label.replace(/ -> Unknown$/, ""),
          ...markdown(signature.documentation),
          parameters: signature.parameters.map((parameter) => ({
            label: parameter.label,
            ...markdown(parameter.documentation),
          })),
          ...(signature.active_parameter === undefined
            ? {}
            : { activeParameter: signature.active_parameter }),
        })),
      };
    },
    "textDocument/inlayHint": ({ range }, _, document) => {
      const asked = new ty.Range(at(range.start), at(range.end));
      return workspace.inlayHints(open(document).handle, asked).flatMap((hint) => {
        const label = hint.label.map((part) => part.label).join("");
        // ty shows a type that it does not know too.
        if (label === ": Unknown") return [];
        const kind = hint.kind === 0 ? (1 as const) : (2 as const);
        return [{ position: position(hint.position), label, kind }];
      });
    },
    "textDocument/codeAction": ({ context }, _, document) => {
      const { handle } = open(document);
      const told: readonly Diagnostic[] = context.diagnostics;
      const asked = new Map(told.map((d) => [keyOf(d.range, d.code), d]));
      return workspace.checkFile(handle).flatMap((found) => {
        const place = found.toRange(workspace);
        const diagnostic = place && asked.get(keyOf(rangeOf(place), found.id()));
        const fixes = diagnostic ? workspace.codeActions(handle, found) : undefined;
        found.free();
        if (!diagnostic || !fixes) return [];
        return fixes
          .filter(({ preferred }) => preferred)
          .map(({ title, edits: all }) => {
            const edits = all.map((e) => ({ range: rangeOf(e.range), newText: e.new_text }));
            const edit = { changes: { [document.uri]: edits } };
            return { title, kind: "quickfix", diagnostics: [diagnostic], edit };
          });
      });
    },
    "textDocument/formatting": (_params, _, document) => {
      let formatted: string | undefined;
      try {
        formatted = workspace.format(open(document).handle);
      } catch {
        // An error of syntax, which the editor marks.
      }
      if (formatted === undefined || formatted === document.text) return [];
      const end = positionAt(document.text, document.text.length);
      return [{ range: { start: { line: 0, character: 0 }, end }, newText: formatted }];
    },
  };
}
