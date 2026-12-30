/** What the editor marks and a run answers with: the compiler's messages, and what is wrong with the program as a whole. */
import type { Diagnostic } from "@paidia/worker";
import { diagnosticsOf } from "./messages.ts";
import type { Fault, Shader } from "./program.ts";

export function problemsOf(
  shader: Shader,
  faults: Fault[],
  log: string,
  text: string,
): Diagnostic[] {
  const rows = text.split("\n");
  const own = faults.map(({ line, message }): Diagnostic => {
    const row = rows[line] ?? "";
    const start = row.length - row.trimStart().length;
    return {
      range: {
        start: { line, character: start },
        end: { line, character: Math.max(row.trimEnd().length, start) },
      },
      severity: 1,
      message,
    };
  });
  return [...own, ...diagnosticsOf(log, shader, text)];
}
