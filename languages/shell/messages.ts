/**
 * What the shell writes about the script, as the output and the editor need it. The script is
 * named `main.sh`, so a message of the shell itself starts `main.sh: line N: `, as Bash's do.
 */
import type { Diagnostic } from "@paidia/worker";
import { marked } from "./findings.ts";

export const SCRIPT = "main.sh";

/** Diagnostics shown for one run, at most: a loop can fail the same way at every turn. */
const MOST = 20;

/**
 * `text` with the lines of the context files taken out of its line numbers: the run puts
 * `offset` lines in front of the script, and the shell counts from there.
 */
export function scriptLines(text: string, offset: number): string {
  if (offset === 0) return text;
  return text.replace(/^main\.sh: line (\d+): /gm, (_, n: string) =>
    Number(n) > offset ? `${SCRIPT}: line ${Number(n) - offset}: ` : "context: ",
  );
}

/**
 * The shell's messages in `stderr` that name a line of `script`, each once: errors, or warnings
 * (2) if the script ended well for all that. A syntax error's second line, the source between
 * quotes, is not one.
 */
export function located(script: string, stderr: string, severity: 1 | 2): Diagnostic[] {
  const lines = script.split("\n");
  const seen = new Set<string>();
  const out: Diagnostic[] = [];
  for (const [whole, n, message] of stderr.matchAll(/^main\.sh: line (\d+): (.+)$/gm)) {
    // A syntax error at the end of the script names the line after the last.
    const line = Math.min(Number(n), lines.length) - 1;
    if (seen.has(whole) || line < 0 || message === undefined || /^`.*'$/.test(message)) continue;
    seen.add(whole);
    const source = lines[line] ?? "";
    const end = source.trimEnd().length;
    const start = source.length - source.trimStart().length;
    out.push({
      range:
        end === 0
          ? marked(lines, { line, character: 0 })
          : { start: { line, character: start }, end: { line, character: end } },
      severity,
      source: "shell",
      message,
    });
    if (out.length === MOST) break;
  }
  return out;
}
