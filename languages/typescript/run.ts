/**
 * The run worker of the TypeScript package: serves the `run` output, `check`, the page's tests
 * (../javascript/check.ts), and the `js` output (the transpiled program). TypeScript 7's `transpileModule` (./tsc.ts) turns the document into an
 * ES module; the run is JavaScript's (../javascript/execute.ts: its output, its end, its
 * workers). A program that has a syntax error does not run: the status is `error` with its
 * diagnostics. A run asks for no types, as Node.js does; `check` does (./workspace.ts), with those of
 * what the site added.
 */
import { isStringLiteralLikeNode } from "typescript-7/ast/is";
import { type Diagnostic, serve, type Server } from "@paidia/worker";
import { check } from "../javascript/check.ts";
import { siteTypes } from "../javascript/declarations.ts";
import { run } from "../javascript/execute.ts";
import { isError, type Language, type Transpiled, withoutMap } from "../javascript/language.ts";
import { type Import, type SiteModules, siteModules, thereIs } from "../javascript/library.ts";
import { warmUp } from "../javascript/module.ts";
import { withHint } from "./hint.ts";
import { COMPILER_OPTIONS, type Compiler, startCompiler, toDiagnostic, version } from "./tsc.ts";
import { Workspace } from "./workspace.ts";

/** The document as JavaScript, and its syntax errors. */
function transpile({ api }: Compiler, code: string): Transpiled {
  const { noEmit: _, ...compilerOptions } = COMPILER_OPTIONS;
  const out = api.transpileModule(code, {
    fileName: "/main.ts",
    reportDiagnostics: true,
    compilerOptions: { ...compilerOptions, sourceMap: true },
  });
  const diagnostics = (out.diagnostics ?? []).map(toDiagnostic);
  return { js: withoutMap(out.outputText), map: out.sourceMapText, diagnostics };
}

/** Where the module names those it imports, with `import(…)`: as TypeScript parses it. */
function importsOf({ api, transport }: Compiler, js: string): Import[] {
  if (!/\b(im|ex)port\b/.test(js)) return [];
  const rootFiles = ["/run.js"] as const;
  transport.setFile(rootFiles[0], js);
  const snapshot = api.createSnapshot({
    createPrograms: [
      {
        rootFiles: [...rootFiles],
        compilerOptions: { ...COMPILER_OPTIONS, allowJs: true, noLib: true, noResolve: true },
      },
    ],
  });
  try {
    const [program] = snapshot.operation.createdPrograms;
    const file = snapshot.getProject(program.id)?.program.getSourceFile(rootFiles[0]);
    return (file?.imports ?? []).flatMap((node) =>
      isStringLiteralLikeNode(node)
        ? [{ specifier: node.text, start: node.getStart(file), end: node.end }]
        : [],
    );
  } finally {
    snapshot.dispose();
  }
}

const failed = (diagnostics: Diagnostic[]) => ({
  status: "error" as const,
  items: [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }],
});

async function start(prelude: string, compiler: Compiler, site: SiteModules): Promise<Server> {
  await warmUp();
  let workspace: Promise<Workspace> | undefined;
  /** The program is checked as in the editor. What that needs is loaded with the first `check`. */
  const typeErrors = async (code: string): Promise<Diagnostic[]> => {
    workspace ??= siteTypes().then(({ files }) => {
      for (const [path, text] of files) compiler.transport.setFile(path, text);
      return new Workspace(compiler);
    });
    const checked = await workspace.catch((error: unknown) => {
      // The next `check` tries again.
      workspace = undefined;
      throw error;
    });
    const name = checked.open("playground:///main.ts", code);
    return checked
      .project()
      .program.getSemanticDiagnostics(name)
      .map(toDiagnostic)
      .map((d) => withHint(d, thereIs(site.available)))
      .filter(isError);
  };
  const language: Language = {
    id: "typescript",
    extension: ".ts",
    transpile: (code) => transpile(compiler, code),
    importsOf: (js) => importsOf(compiler, js),
    typeErrors,
  };
  return {
    name: "typescript",
    version,
    produce: {
      run: (ctx) => run(ctx, language, prelude, site),
      check: (ctx) => check(ctx, language, prelude, site),
      js: ({ document }) => {
        const { js, diagnostics } = transpile(compiler, document.text);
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
