/**
 * The worker that serves a package's outputs, for OCaml and, with its own
 * `language`, OxCaml (toplevel.ts of each calls `start`; with `structure`, the
 * toplevel runs each part as the structures of a compiled file). It loads the toplevel
 * (toplevel.ml, compiled to WebAssembly or to JavaScript: the variant's
 * files have one of the two scripts) and speaks JSON-RPC for it with `serve`
 * (@paidia/worker).
 *
 * A classic worker: Chromium starts no module worker from the frame's blob:
 * URL. The WebAssembly loader finishes after this script returns, so the
 * worker says (`playground.starting`) that it is not ready until the toplevel
 * calls `playgroundReady`; a module that does not compile or start rejects
 * that, and the host takes the JavaScript variant.
 */
import type { OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import outputs from "./outputs.json" with { type: "json" };
import { execute, type Toplevel } from "./run.ts";

const scope = globalThis as unknown as {
  playground: {
    files: readonly string[];
    starting(promise: PromiseLike<unknown>): void;
  };
  importScripts(...urls: string[]): void;
  playgroundOcaml?: Toplevel;
  playgroundReady?: () => void;
};

export function start(language: string, structure = false): void {
  scope.playground.starting(
    new Promise<void>((ready) => {
      // The toplevel calls this once it is up (toplevel.ml).
      scope.playgroundReady = ready;
    }),
  );
  scope.importScripts(
    scope.playground.files.includes("ocaml-wasm.js") ? "ocaml-wasm.js" : "ocaml-js.js",
  );
  const toplevel = () => scope.playgroundOcaml as Toplevel;
  // A package with an id of its own (`mkOcamlEngine { id }`, D62) names it in the toplevel.
  const languageOf = () => toplevel().language || language;

  serve({
    name: `${language}-toplevel`,
    outputs: outputs as OutputDecl[],
    produce: {
      run: ({ document, context, emit, step, firstLine, session }) => {
        const { status, diagnostics } = execute(
          toplevel(),
          document.text,
          context,
          "run",
          emit,
          languageOf(),
          structure,
          { firstLine, onStep: step, ...(session === undefined ? {} : { session }) },
        );
        return {
          status,
          items:
            diagnostics.length > 0
              ? [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }]
              : [],
        };
      },
      // Its verdict is on the document alone, so it declares no session.
      check: ({ document, context, step, firstLine }) => {
        const { status, diagnostics, verdicts } = execute(
          toplevel(),
          document.text,
          context,
          "check",
          () => {},
          languageOf(),
          structure,
          { firstLine, onStep: step },
        );
        return {
          status,
          items: [
            {
              kind: "application/vnd.playground.verdicts+json",
              data: (verdicts ?? []).map((v) => ({
                name: v.name,
                ok: v.passed,
                ...(v.detail ? { message: v.detail } : {}),
              })),
            },
            ...(diagnostics.length > 0
              ? [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }]
              : []),
          ],
        };
      },
    },
    // The environment that a session's runs share (docs/plan.md L66).
    reset: (session) => toplevel().forget(session),
    release: (_refs, sessions) => {
      for (const session of sessions) toplevel().forget(session);
    },
  });
}
