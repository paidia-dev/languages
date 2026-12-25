/**
 * What the assembly languages with an assembler of LLVM or NASM say of a text that assembled: x86-64's
 * two packages and ARM's (docs/plan.md L82).
 */
import type { Item, Range } from "@paidia/protocol";

/** What the assembler says of a place; severity 1 is an error, 2 a warning. */
interface Problem {
  range: Range;
  severity: number;
  message: string;
}

/** A line of the document by its number in the reader's code, which starts at `firstLine`. */
export const lineName = (line: number, firstLine: number) =>
  line < firstLine ? `line ${line + 1} of the page's setup` : `line ${line - firstLine + 1}`;

/** The warnings of a program that assembled, before what it prints: as text, and as marks. */
export function warnings(problems: Problem[], source: string, firstLine: number): Item[] {
  const all = problems.filter((p) => p.severity === 2);
  if (all.length === 0) return [];
  const lines = all.map(
    (p) => `${lineName(p.range.start.line, firstLine)}: warning: ${p.message}\n`,
  );
  return [
    {
      kind: "text/x-ansi",
      id: "assembler",
      data: { stream: "stderr", text: lines.join("") },
    },
    {
      kind: "application/vnd.playground.diagnostics+json",
      id: "assembled",
      data: all.map((problem) => ({ ...problem, source })),
    },
  ];
}
