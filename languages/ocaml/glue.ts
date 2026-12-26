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
import { serve, type TextDocument } from "@paidia/worker";
import { withoutInput } from "../ended.ts";
import { feed, Files, install, stopped, takeExit, use } from "./files.ts";
import { type ExecuteOptions, execute, PROGRAM, type Toplevel, writtenItems } from "./run.ts";

const scope = globalThis as unknown as {
  importScripts(...urls: string[]): void;
  playgroundOcaml?: Toplevel;
  playgroundReady?: () => void;
};

export function start(language: string, structure = false): void {
  self.playground.starting(
    new Promise<void>((ready) => {
      // The toplevel calls this once it is up (toplevel.ml).
      scope.playgroundReady = ready;
    }),
  );
  install();
  scope.importScripts(
    self.playground.files.includes("ocaml-wasm.js") ? "ocaml-wasm.js" : "ocaml-js.js",
  );
  const toplevel = () => scope.playgroundOcaml as Toplevel;
  // A package with an id of its own (`engines.ocaml pkgs { id = …; }`, D62) names it in the toplevel.
  const languageOf = () => toplevel().language || language;
  // The files of each session.
  const written = new Map<string, Files>();
  const forget = (session?: string) => {
    toplevel().forget(session);
    for (const [name, files] of written)
      if (session === undefined || session === name) {
        files.close();
        written.delete(name);
      }
  };
  const run = (document: TextDocument, options: ExecuteOptions = {}) => {
    const { session } = options;
    const files = (session !== undefined && written.get(session)) || new Files();
    if (session !== undefined) written.set(session, files);
    use(files);
    // Nothing yet: the toplevel first drops what the last run left unread.
    feed([PROGRAM]);
    takeExit();
    try {
      return execute(toplevel(), document, {
        ...options,
        language: languageOf(),
        structure,
        exited: takeExit,
        stopped,
      });
    } finally {
      if (session === undefined) files.close();
    }
  };

  serve({
    name: `${language}-toplevel`,
    produce: {
      run: (context) => {
        const { document, emit, step, session, stdin, argv = [] } = context;
        const { status, diagnostics } = run(document, {
          given: () => {
            const args = [PROGRAM, ...argv];
            const say = withoutInput(context);
            feed(args, stdin, () => {
              // A question stands before what is said of the answer.
              const written = writtenItems(toplevel().written());
              if (written.length > 0) emit(written);
              say();
            });
            return args;
          },
          onItems: emit,
          onStep: step,
          ...(session === undefined ? {} : { session }),
        });
        return {
          status,
          items:
            diagnostics.length > 0
              ? [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }]
              : [],
        };
      },
      // Its verdict is on the document alone, so it declares no session.
      check: ({ document, tests = "", step }) => {
        const { status, diagnostics, verdicts } = run(document, {
          tests,
          onStep: step,
        });
        return {
          status,
          items: [
            {
              kind: "application/vnd.playground.verdicts+json",
              data: (verdicts ?? []).map(({ passed, detail, ...verdict }) => ({
                ...verdict,
                ok: passed,
                ...(detail ? { message: detail } : {}),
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
    reset: forget,
    release: (_refs, sessions) => {
      for (const session of sessions) forget(session);
    },
  });
}
