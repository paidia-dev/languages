/**
 * TypeScript as the run reads it, by TypeScript 7's API (./tsc.ts): for the run (./run.ts), and for what
 * the editor says of the files beside the code (./server.ts, ./lsp.ts).
 */
import { isStringLiteralLikeNode } from "typescript-7/ast/is";
import { type Language, type Transpiled, withoutMap } from "../javascript/language.ts";
import type { Import } from "../javascript/library.ts";
import { COMPILER_OPTIONS, type Compiler, toDiagnostic } from "./tsc.ts";

/** The document as JavaScript, and its syntax errors. */
function transpile({ api }: Compiler, code: string, file = "main.ts"): Transpiled {
  const { noEmit: _, allowImportingTsExtensions: __, ...compilerOptions } = COMPILER_OPTIONS;
  const out = api.transpileModule(code, {
    fileName: `/${file}`,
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
        compilerOptions: { ...COMPILER_OPTIONS, noLib: true, noResolve: true },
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

export const typescript = (compiler: Compiler): Language => ({
  id: "typescript",
  extension: ".ts",
  transpile: (code, file) => transpile(compiler, code, file),
  importsOf: (js) => importsOf(compiler, js),
});
