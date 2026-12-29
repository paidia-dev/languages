/**
 * The language worker of OpenQASM and Q#: the language service of Microsoft's Quantum Development Kit, whose
 * answers are put in LSP's form. It compiles the document after each change and never runs it. The run
 * worker is a separate one (run.ts), so that a program that never ends does not stop the editor.
 */
import { type Position, serve, type Server, type TextDocument } from "@paidia/worker";
import type { Problem, WorkspaceEdit } from "qsharp-lang/lib/web/qsc_wasm.js";
import { libraryPath, libraryUri } from "../library-text.ts";
import { loadKit, SEVERITY } from "./engine.ts";

/** Where the kit has its library. */
const LIBRARY = "qsharp-library-source:";

/** LSP's numbers for the kinds of the kit. */
const KIND: Record<string, number> = {
  function: 3,
  interface: 8,
  keyword: 14,
  module: 9,
  property: 10,
  variable: 6,
  typeParameter: 25,
  field: 5,
  class: 7,
};

type At = { position: Position };

const edits = ({ changes }: WorkspaceEdit) => ({ changes: Object.fromEntries(changes) });

async function start(): Promise<Server> {
  const kit = (await loadKit())(0);
  const service = new kit.LanguageService();
  const problems = new Map<string, Problem[]>();
  // A page's program is one file: there is no project to find.
  const nothing = async () => null;
  const host = {
    readFile: nothing,
    listDirectory: async () => [],
    resolvePath: nothing,
    fetchGithub: nothing,
    findManifestDirectory: nothing,
  };
  const rest = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  void service.start_update_loop(
    (uri, _, found) => problems.set(uri, found),
    () => {},
    host,
    rest,
  );

  /** The document's address, once the service has read the text that the question is about. */
  const seen = async ({ uri, version }: TextDocument) => {
    await service.wait_for_document_version(uri, version, 20_000);
    return uri;
  };

  return {
    name: "qdk",
    capabilities: {
      completionProvider: { triggerCharacters: ["@", "."] },
      signatureHelpProvider: { triggerCharacters: ["(", ","] },
      workspace: { textDocumentContent: { schemes: ["playground"] } },
    },
    diagnose: async (document) => {
      const { uri, version, text, languageId } = document;
      service.update_document(uri, version, text, languageId);
      return (problems.get(await seen(document)) ?? []).map(({ range, message, severity }) => ({
        range,
        message,
        severity: SEVERITY[severity],
        source: "qdk",
      }));
    },
    hover: async (document, position) =>
      service.get_hover(await seen(document), position)?.contents ?? null,
    completion: async (document, position) =>
      service
        .get_completions(await seen(document), position)
        .items.map(({ kind, ...item }) => ({ ...item, kind: KIND[kind] ?? 1 })),
    requests: {
      "textDocument/definition": async ({ position }: At, _, document) => {
        const place = service.get_definition(await seen(document), position);
        const uri = place && (libraryUri(place.source, LIBRARY) ?? place.source);
        return uri ? { uri, range: place.span } : null;
      },
      "workspace/textDocumentContent": ({ uri }) => {
        const path = libraryPath(uri);
        const text = path && kit.get_library_source_content(LIBRARY + path);
        return text ? { text } : null;
      },
      "textDocument/references": async ({ position }: At, _, document) =>
        service
          .get_references(await seen(document), position, true)
          .filter((place) => place.source === document.uri)
          .map((place) => ({ uri: place.source, range: place.span })),
      "textDocument/signatureHelp": async ({ position }: At, _, document) =>
        service.get_signature_help(await seen(document), position) ?? null,
      "textDocument/prepareRename": async ({ position }: At, _, document) => {
        const found = service.prepare_rename(await seen(document), position);
        return found ? { range: found.range, placeholder: found.newText } : null;
      },
      "textDocument/rename": async ({ position, newName }, _, document) =>
        edits(service.get_rename(await seen(document), position, newName)),
      "textDocument/formatting": async (_, __, document) =>
        service.get_format_changes(await seen(document)),
      "textDocument/codeAction": async ({ range }, _, document) =>
        service.get_code_actions(await seen(document), range).map(({ title, edit }) => ({
          title,
          kind: "quickfix",
          ...(edit ? { edit: edits(edit) } : {}),
        })),
    },
  };
}

serve(start());
