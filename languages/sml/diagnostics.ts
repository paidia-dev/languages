/**
 * An analysis's failure and warnings as LSP diagnostics, for the language
 * server (live) and the run worker (the items of a failed run).
 */
import { positionAt } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import type { Analysis, Span } from "./analyse.ts";

/** `text` is what was analysed. */
export function diagnosticsOf(analysis: Analysis, text: string): Diagnostic[] {
  const range = (span: Span) => ({
    start: positionAt(text, span.start),
    end: positionAt(text, span.end),
  });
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
