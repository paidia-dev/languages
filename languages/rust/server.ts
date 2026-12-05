/**
 * The Rust package's worker: rust-analyzer's analysis, compiled to
 * WebAssembly (languages/rust/analyzer), behind LSP. It serves diagnostics
 * (rust-analyzer's own, with no `cargo check`), hover and completion, and the
 * `expand` output: the macro call at the cursor, expanded.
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
  type Document,
  type Position,
  serve,
  type Server,
} from "@paidia/worker";

interface Session {
  set_text(text: string): void;
  diagnostics(): string;
  hover(line: number, character: number): string;
  completion(line: number, character: number): string;
  expand(line: number, character: number): string;
}

declare const wasm_bindgen: {
  (init: { module_or_path: Promise<Response> }): Promise<unknown>;
  Session: new (sysroot: string) => Session;
};

const OUTPUTS = [
  {
    id: "expand",
    title: "Expand macro",
    triggers: ["demand"],
    needs: "position",
    kinds: [
      "application/vnd.playground.code+json",
      "text/plain",
      "application/vnd.playground.diagnostics+json",
    ],
    timeoutMs: 20000,
  },
] satisfies NonNullable<Server["outputs"]>;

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

function start(created: Session) {
  let session = created;
  let loaded: { uri: string; text: string } | undefined;

  /** The analysis, holding this document's text. */
  const load = (document: Document): Session => {
    if (loaded?.uri !== document.uri || loaded.text !== document.text) {
      session.set_text(document.text);
      loaded = { uri: document.uri, text: document.text };
    }
    return session;
  };

  /** A panic in WebAssembly leaves the instance unusable: start over. */
  const guarded = async <T>(document: Document, f: (s: Session) => T): Promise<T> => {
    try {
      return f(load(document));
    } catch (error) {
      loaded = undefined;
      session = await create();
      throw error;
    }
  };

  serve({
    name: "rust-analyzer",
    capabilities: { completionProvider: { triggerCharacters: [".", ":"] } },
    outputs: OUTPUTS,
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
  });
}

(
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground.starting(create().then(start));
