/**
 * The run worker of the TypeScript package: serves the `run` output, `check`, the page's tests
 * (../javascript/check.ts), and the `js` output (the transpiled program). TypeScript 7's `transpileModule` (./transpile.ts) turns the document into an
 * ES module; the run is JavaScript's (../javascript/execute.ts: its output, its end, its
 * workers). A program that has a syntax error does not run: the status is `error` with its
 * diagnostics. A run asks for no types, as Node.js does; `check` does (./workspace.ts), with those of
 * what the site added.
 */
import { type Diagnostic, serve, type Server, type TextDocument } from "@paidia/worker";
import { check } from "../javascript/check.ts";
import { siteTypes } from "../javascript/declarations.ts";
import { run } from "../javascript/execute.ts";
import { isError, type Language } from "../javascript/language.ts";
import { type SiteModules, siteModules } from "../javascript/library.ts";
import { withHint } from "./hint.ts";
import { typescript } from "./transpile.ts";
import { type Compiler, startCompiler, toDiagnostic, version } from "./tsc.ts";
import { Workspace } from "./workspace.ts";

const failed = (diagnostics: Diagnostic[]) => ({
  status: "error" as const,
  items: [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }],
});

async function start(prelude: string, compiler: Compiler, site: SiteModules): Promise<Server> {
  let workspace: Promise<Workspace> | undefined;
  /** The program is checked as in the editor. What that needs is loaded with the first `check`. */
  const typeErrors = async (document: TextDocument): Promise<Diagnostic[]> => {
    workspace ??= siteTypes().then(({ files }) => {
      for (const [path, text] of files) compiler.transport.setFile(path, text);
      return new Workspace(compiler);
    });
    const checked = await workspace.catch((error: unknown) => {
      // The next `check` tries again.
      workspace = undefined;
      throw error;
    });
    const name = checked.open(document);
    return [
      ...checked
        .project()
        .program.getSemanticDiagnostics(name)
        .map(toDiagnostic)
        .map((d) => withHint(d, site.available, document.files))
        .filter(isError),
      ...checked.inFiles(document),
    ];
  };
  const language: Language = { ...typescript(compiler), typeErrors };
  return {
    name: "typescript",
    version,
    produce: {
      run: (ctx) => run(ctx, language, prelude, site),
      check: (ctx) => check(ctx, language, prelude, site),
      js: ({ document }) => {
        const { js, diagnostics } = language.transpile(document.text);
        if (diagnostics.some(isError)) return failed(diagnostics);
        return {
          status: "ok",
          items: [
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "javascript", text: js },
            },
          ],
        };
      },
    },
  };
}

serve(
  Promise.all([
    fetch("worker-prelude.js").then((r) => r.text()),
    startCompiler(),
    siteModules(),
  ]).then(([prelude, compiler, site]) => start(prelude, compiler, site)),
);
