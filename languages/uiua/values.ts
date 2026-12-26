/**
 * How a run's values become items, in the stack's order: text values together as `text/plain`
 * (what the program printed is `text/x-ansi`, so that a page can tell them apart), a picture on
 * its own.
 */
import type { Diagnostic, Position } from "@paidia/worker";
import type { Item } from "@paidia/protocol";
import { endedWith } from "../ended.ts";
import type { Outcome } from "./engine.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

export function valueItems(values: Outcome["values"]): Item[] {
  const items: Item[] = [];
  let lines: string[] = [];
  const flush = () => {
    if (lines.length > 0) items.push({ kind: "text/plain", data: lines.join("") });
    lines = [];
  };
  for (const value of values) {
    if (value.svg === undefined) lines.push(`${value.text ?? ""}\n`);
    else {
      flush();
      items.push({ kind: "image/svg+xml", data: value.svg });
    }
  }
  flush();
  return items;
}

/**
 * The error's text, and the diagnostics, `firstLine` lines further down in the document. The text's
 * `id` keeps it apart from what the program wrote to stderr.
 */
export function remarkItems({ report, exit, diagnostics }: Outcome, firstLine: number): Item[] {
  const items: Item[] = [];
  const text = exit ? endedWith(exit) : report?.trimEnd();
  if (text)
    items.push({
      kind: "text/x-ansi",
      id: "end",
      data: { stream: "stderr", text: `${text}\n` },
    });
  return [...items, ...errorItems(diagnostics, firstLine)];
}

/** The diagnostics, `firstLine` lines further down in the document. */
export function errorItems(diagnostics: Diagnostic[], firstLine: number): Item[] {
  if (diagnostics.length === 0) return [];
  const down = (at: Position) => ({ ...at, line: at.line + firstLine });
  const placed = diagnostics.map(
    (d): Diagnostic => ({ ...d, range: { start: down(d.range.start), end: down(d.range.end) } }),
  );
  return [{ kind: DIAGNOSTICS, data: placed }];
}
