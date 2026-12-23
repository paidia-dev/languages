/**
 * The run worker of the TypeScript package: serves the `run` output, `check`, the page's tests
 * (../javascript/check.ts), and the `js` output (the transpiled program). TypeScript 7's `transpileModule` (./tsc.ts) turns the document into an
 * ES module; the run is JavaScript's (../javascript/execute.ts: its output, its end, its
 * workers). A program that has a syntax error does not run: the status is `error` with its
 * diagnostics. Types are the language worker's: `transpileModule` reports syntax only.
 */
import { isStringLiteralLikeNode } from "typescript-7/ast/is";
import type { OutputDecl } from "@paidia/protocol";
import { type Diagnostic, serve } from "@paidia/worker";
import {
  check,
  hiddenCode,
  type Language,
  type Transpiled,
  withoutMap,
} from "../javascript/check.ts";
import { execute } from "../javascript/execute.ts";
import { type Import, type SiteModules, siteModules } from "../javascript/library.ts";
import { warmUp } from "../javascript/module.ts";
import { shifted } from "../javascript/positions.ts";
import { COMPILER_OPTIONS, type Compiler, startCompiler, toDiagnostic, version } from "./tsc.ts";

interface Config {
  outputs: OutputDecl[];
}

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

async function start(config: Config, prelude: string, compiler: Compiler, site: SiteModules) {
  await warmUp();
  const language: Language = {
    tests: "tests.ts",
    transpile: (code) => transpile(compiler, code),
    importsOf: (js) => importsOf(compiler, js),
  };
  serve({
    name: "typescript",
    version,
    outputs: config.outputs,
    // They print through the worker's one `console` (../javascript/execute.ts).
    inTurn: ["run", "check"],
    produce: {
      run: async ({ document, context, print, signal }) => {
        // Hidden and visible context files come first, as one source.
        const hidden = hiddenCode(context);
        const { js, diagnostics } = transpile(compiler, hidden.text + document.text);
        if (diagnostics.some((d) => d.severity === 1))
          return failed(shifted(diagnostics, hidden.lines));
        const program = { js, imports: importsOf(compiler, js) };
        const ok = await execute(program, print, signal, prelude, site);
        return ok ? "ok" : "error";
      },
      check: (ctx) => check(ctx, language, prelude, site),
      js: ({ document }) => {
        const { js, diagnostics } = transpile(compiler, document.text);
        if (diagnostics.some((d) => d.severity === 1)) return failed(diagnostics);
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
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(
  Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    fetch("worker-prelude.js").then((r) => r.text()),
    startCompiler(),
    siteModules(),
  ]).then(([config, prelude, compiler, site]) => start(config, prelude, compiler, site)),
);
