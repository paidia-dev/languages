/**
 * The Rust package's worker: rust-analyzer's analysis, compiled to
 * WebAssembly (languages/rust/analyzer), behind LSP. It serves diagnostics
 * (rust-analyzer's own, with no `cargo check`), hover, completion, definitions
 * (also in the standard library's sources), references, rename, signature help
 * and inlay hints, and the `expand` output: the macro call at the cursor,
 * expanded. Nothing formats: rustfmt is no part of rust-analyzer.
 *
 * The file is the wasm-bindgen glue (`--target no-modules`, which defines the
 * global `wasm_bindgen`) followed by this code (build.ts joins them), one
 * classic script: a module worker made from a blob: URL does not start in
 * Chromium inside the frame's opaque origin.
 *
 * One analysis holds one document. The host may open several; the worker loads
 * the one a request is about, and rust-analyzer recomputes only what its text
 * changed (the standard library's results stay).
 */
import {
  type CompletionItem,
  type Diagnostic,
  type Position,
  type Requests,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { offsetAt } from "@paidia/protocol";
import { CONTENT, libraryPath, libraryUri } from "../library-text.ts";

interface Session {
  set_text(text: string): void;
  diagnostics(): string;
  hover(line: number, character: number): string;
  completion(line: number, character: number): string;
  expand(line: number, character: number): string;
  definition(line: number, character: number): string;
  library_text(path: string): string | undefined;
  references(line: number, character: number, declared: boolean): string;
  prepare_rename(line: number, character: number): string;
  rename(line: number, character: number, name: string): string;
  signature(line: number, character: number): string;
  hints(first: number, last: number): string;
}

declare const wasm_bindgen: {
  (init: { module_or_path: Promise<Response> }): Promise<unknown>;
  Session: new (sysroot: string) => Session;
};

/** What a method of `Session` gives: JSON, or an empty string for nothing. */
const read = <T>(answer: string): T | null => (answer === "" ? null : (JSON.parse(answer) as T));

type Range = Diagnostic["range"];
type Answer<M extends keyof Requests> = Exclude<
  Awaited<ReturnType<NonNullable<Requests[M]>>>,
  null | undefined
>;

/** The root that `libraryUri` takes a path below. */
const LIBRARY = "file:///library/";

async function create(): Promise<Session> {
  const [, sysroot] = await Promise.all([
    wasm_bindgen({ module_or_path: fetch("rust_analysis_bg.wasm") }),
    fetch("sysroot.json").then((r) => r.text()),
  ]);
  const session = new wasm_bindgen.Session(sysroot);
  // The first analysis loads the sysroot's crates: do it now, so a page's first diagnostics do
  // not wait for it (the host's session waits one second for a document's diagnostics).
  session.set_text("fn main() {}\n");
  session.diagnostics();
  return session;
}

function start(created: Session): Server {
  let session = created;
  let loaded: { uri: string; text: string } | undefined;

  /** The analysis, holding this document's text. */
  const load = (document: TextDocument): Session => {
    if (loaded?.uri !== document.uri || loaded.text !== document.text) {
      session.set_text(document.text);
      loaded = { uri: document.uri, text: document.text };
    }
    return session;
  };

  /** A panic in WebAssembly leaves the instance unusable: start over. */
  const guarded = async <T>(document: TextDocument, f: (s: Session) => T): Promise<T> => {
    try {
      return f(load(document));
    } catch (error) {
      loaded = undefined;
      session = await create();
      throw error;
    }
  };

  return {
    name: "rust-analyzer",
    capabilities: {
      completionProvider: { triggerCharacters: [".", ":"] },
      signatureHelpProvider: { triggerCharacters: ["(", ",", "<"], retriggerCharacters: [")"] },
      workspace: { textDocumentContent: { schemes: ["playground"] } },
    },
    diagnose: (document) =>
      guarded(document, (s) => {
        const found = JSON.parse(s.diagnostics()) as (Diagnostic & { unnecessary?: boolean })[];
        return found.map(
          ({ unnecessary, ...d }): Diagnostic => ({
            ...d,
            source: "rust-analyzer",
            ...(unnecessary ? { tags: [1] } : {}),
          }),
        );
      }),
    hover: (document, { line, character }: Position) =>
      guarded(document, (s) => {
        const answer = s.hover(line, character);
        return answer === "" ? null : (JSON.parse(answer) as { markdown: string }).markdown;
      }),
    completion: (document, { line, character }: Position) =>
      guarded(document, (s) => JSON.parse(s.completion(line, character)) as CompletionItem[]),
    requests: {
      "textDocument/definition": ({ position: at }, _, document) =>
        guarded(document, (s) =>
          (JSON.parse(s.definition(at.line, at.character)) as { path: string; range: Range }[])
            .map(({ path, range }) => ({
              uri: path === "" ? document.uri : libraryUri(LIBRARY + path, LIBRARY),
              range,
            }))
            .filter((place): place is { uri: string; range: Range } => place.uri !== undefined),
        ),
      [CONTENT]: ({ uri }) => {
        const path = libraryPath(uri);
        const text = path === undefined ? undefined : session.library_text(path);
        return text === undefined ? null : { text };
      },
      "textDocument/references": ({ position: at, context }, _, document) =>
        guarded(document, (s) =>
          (
            JSON.parse(s.references(at.line, at.character, context.includeDeclaration)) as Range[]
          ).map((range) => ({ uri: document.uri, range })),
        ),
      "textDocument/prepareRename": ({ position: at }, _, document) =>
        guarded(document, (s) => {
          const range = read<Range>(s.prepare_rename(at.line, at.character));
          if (range === null) return null;
          // rust-analyzer names a range in the library's names too, and refuses only the new name.
          const isLifetime = document.text[offsetAt(document.text, range.start)] === "'";
          const probe = isLifetime ? "'renamed" : "renamed";
          return s.rename(at.line, at.character, probe) === "" ? null : range;
        }),
      "textDocument/rename": ({ position: at, newName }, _, document) =>
        guarded(document, (s) => {
          const edits = read<{ range: Range; newText: string }[]>(
            s.rename(at.line, at.character, newName),
          );
          return edits && { changes: { [document.uri]: edits } };
        }),
      "textDocument/signatureHelp": ({ position: at }, _, document) =>
        guarded(document, (s) => {
          type Help = Answer<"textDocument/signatureHelp">;
          const signature = read<Help["signatures"][number] & { documentation?: string }>(
            s.signature(at.line, at.character),
          );
          if (signature === null) return null;
          const { documentation: value, ...rest } = signature;
          return {
            signatures: [
              value === undefined
                ? rest
                : { ...rest, documentation: { kind: "markdown" as const, value } },
            ],
          };
        }),
      "textDocument/inlayHint": ({ range }, _, document) =>
        guarded(
          document,
          (s) =>
            JSON.parse(
              s.hints(range.start.line, range.end.line),
            ) as Answer<"textDocument/inlayHint">,
        ),
    },
    produce: {
      expand: async ({ document, range }) => {
        const at = range?.start ?? { line: 0, character: 0 };
        const answer = await guarded(document, (s) => s.expand(at.line, at.character));
        if (answer === "")
          return {
            status: "ok",
            items: [{ kind: "text/plain", data: "No macro call at the cursor." }],
          };
        const { name, expansion } = JSON.parse(answer) as { name: string; expansion: string };
        return {
          status: "ok",
          items: [
            { kind: "text/plain", data: `Expansion of ${name}` },
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "rust", text: expansion },
            },
          ],
        };
      },
    },
  };
}

serve(create().then(start));
