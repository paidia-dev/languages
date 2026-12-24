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
 * `text` with the lines counted from the reader's first: the shell counts the `firstLine` lines that
 * the page put before it too. A message about one of those names the setup.
 */
export function scriptLines(text: string, firstLine: number): string {
  if (firstLine === 0) return text;
  return text.replace(/^main\.sh: line (\d+): /gm, (_, n: string) =>
    Number(n) > firstLine ? `${SCRIPT}: line ${Number(n) - firstLine}: ` : `the setup: line ${n}: `,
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
