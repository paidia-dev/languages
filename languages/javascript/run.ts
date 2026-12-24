/**
 * The run worker of the JavaScript package: serves the `run` output, and `check`, the page's tests
 * (./check.ts). TypeScript 6's `transpileModule` (typescript.js, loaded as a script) reads the
 * document for its syntax errors and gives the module to run (./execute.ts: its output, its end, its
 * workers). A program that has a syntax error does not run: the status is `error` with its
 * diagnostics.
 */
import type * as TS from "typescript";
import { type Diagnostic, serve, type Server } from "@paidia/worker";
import { check, type Language, type Transpiled, withoutMap } from "./check.ts";
import { execute } from "./execute.ts";
import { type Import, type SiteModules, siteModules } from "./library.ts";
import { warmUp } from "./module.ts";
import { lineStarts, positionAt } from "./positions.ts";

importScripts("typescript.js");
const ts = (globalThis as unknown as { ts: typeof TS }).ts;

function transpile(code: string): Transpiled {
  const out = ts.transpileModule(code, {
    fileName: "main.js",
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.ESNext,
      allowJs: true,
      sourceMap: true,
    },
  });
  const starts = lineStarts(code);
  const diagnostics: Diagnostic[] = (out.diagnostics ?? [])
    .filter((d) => d.start !== undefined)
    .map((d) => ({
      range: {
        start: positionAt(starts, d.start ?? 0),
        end: positionAt(starts, (d.start ?? 0) + (d.length ?? 0)),
      },
      severity: d.category === ts.DiagnosticCategory.Error ? 1 : 2,
      source: "ts",
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    }));
  return { js: withoutMap(out.outputText), map: out.sourceMapText, diagnostics };
}

/** Where the module names those it imports, with `import(…)`. */
const importsOf = (js: string): Import[] =>
  ts.preProcessFile(js, true, false).importedFiles.map(({ fileName, pos, end }) => ({
    specifier: fileName,
    start: pos,
    // Without the quotes.
    end: end + 2,
  }));

const language: Language = { tests: "tests.js", transpile, importsOf };

async function start(prelude: string, site: SiteModules): Promise<Server> {
  await warmUp();
  return {
    name: "javascript",
    version: ts.version,
    produce: {
      run: async ({ document, print, signal }) => {
        const { js, diagnostics } = transpile(document.text);
        if (diagnostics.some((d) => d.severity === 1))
          return {
            status: "error",
            items: [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }],
          };
        const program = { js, imports: importsOf(js) };
        const ok = await execute(program, print, signal, prelude, site);
        return ok ? "ok" : "error";
      },
      check: (ctx) => check(ctx, language, prelude, site),
    },
  };
}

serve(
  Promise.all([fetch("worker-prelude.js").then((r) => r.text()), siteModules()]).then(
    ([prelude, site]) => start(prelude, site),
  ),
);
