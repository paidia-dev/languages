/**
 * JavaScript as the run reads it, by TypeScript 6 (`ts`, typescript.js as a script): for the run (./run.ts),
 * and for what the editor says of the files beside the code (./lsp.ts).
 */
import { positionAt } from "@paidia/protocol";
import type * as TS from "typescript";
import type { Diagnostic } from "@paidia/worker";
import { type Language, type Transpiled, withoutMap } from "./language.ts";
import type { Import } from "./library.ts";

export function javascript(ts: typeof TS): Language {
  function transpile(code: string, file = "main.js"): Transpiled {
    const out = ts.transpileModule(code, {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: {
        // The newest with a date: `ESNext` leaves decorators, which no browser runs yet.
        target: ts.ScriptTarget.ES2025,
        module: ts.ModuleKind.ESNext,
        allowJs: true,
        sourceMap: true,
      },
    });
    const diagnostics: Diagnostic[] = (out.diagnostics ?? [])
      .filter((d) => d.start !== undefined)
      .map((d) => ({
        range: {
          start: positionAt(code, d.start ?? 0),
          end: positionAt(code, (d.start ?? 0) + (d.length ?? 0)),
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

  return { id: "javascript", extension: ".js", transpile, importsOf };
}
