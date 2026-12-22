/**
 * What both workers of the Scala package give the compiler and take from it: the document as
 * `Main.scala`, a page's hidden files beside it as files of their own, and the compiler's
 * diagnostics as LSP's. Scala compiles several files together, so a prelude or setup needs no
 * splicing and the document's positions stay its own.
 */
import type { Diagnostic } from "@paidia/worker";
import type { ForkDiagnostic, SourceFile } from "./compiler.ts";

/** The document's file name, as diagnostics name it. */
export const MAIN = "Main.scala";

/** The document, the site's own code and the hidden files that go with it, in order, as files. */
export function sources(
  text: string,
  own: readonly SourceFile[] = [],
  context: readonly { text: string }[] = [],
): SourceFile[] {
  return [
    ...own,
    ...context.map((c, i) => ({ path: `Context${i + 1}.scala`, content: c.text })),
    { path: MAIN, content: text },
  ];
}

/** A fork diagnostic as LSP's; positions from 0 in both. */
export function toLsp(d: ForkDiagnostic): Diagnostic {
  const line = d.line ?? 0;
  const character = d.column ?? 0;
  const end = {
    line: d.endLine ?? line,
    character: d.endColumn ?? (d.endLine === null ? character : 0),
  };
  return {
    range: { start: { line, character }, end },
    severity: d.severity === "error" ? 1 : 2,
    source: "scala",
    message: d.message,
    ...(d.code ? { code: d.code } : {}),
  };
}

/**
 * The diagnostics of the document; one in a hidden file, or of none, is placed at the document's
 * start with its file and line named. A warning in the site's own code, by the files in `own`, is
 * for the site's author, who saw it when the package was built.
 */
export function documentDiagnostics(
  diagnostics: readonly ForkDiagnostic[],
  own: readonly SourceFile[] = [],
): Diagnostic[] {
  const shown = diagnostics.filter(
    (d) => d.severity === "error" || !own.some(({ path }) => path === d.file),
  );
  return shown.map((d) => {
    if (d.file === MAIN) return toLsp(d);
    const where = d.file === null ? "" : `${d.file}:${(d.line ?? 0) + 1}: `;
    return { ...toLsp(d), range: ORIGIN_RANGE, message: `${where}${d.message}` };
  });
}

const ORIGIN_RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
