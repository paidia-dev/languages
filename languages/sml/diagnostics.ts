/**
 * An analysis's failure and warnings as LSP diagnostics, for the language
 * server (live) and the run worker (the items of a failed run).
 */
import type { Diagnostic } from "@code-playgrounds/worker";
import type { Analysis, Span } from "./analyse.ts";
import { lineStarts, positionAt } from "./positions.ts";

/**
 * `text` is what was analysed; `skip` characters of its start are a context
 * (a prelude) that is not the document: a diagnostic inside it is shown at
 * the document's start.
 */
export function diagnosticsOf(analysis: Analysis, text: string, skip = 0): Diagnostic[] {
  const starts = lineStarts(text);
  const range = (span: Span) => {
    if (span.start < skip)
      return { start: positionAt(starts, skip), end: positionAt(starts, skip) };
    return { start: positionAt(starts, span.start), end: positionAt(starts, span.end) };
  };
  const diagnostics: Diagnostic[] = [];
  for (const step of analysis.steps)
    for (const warning of step.warnings)
      diagnostics.push({
        range: range(warning),
        severity: 2,
        source: "sosml",
        message: warning.message,
      });
  const { failure } = analysis;
  if (failure)
    diagnostics.push({
      range: range(failure),
      severity: 1,
      source: "sosml",
      message: failure.message,
    });
  return diagnostics;
}
