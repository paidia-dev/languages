/**
 * How a run's values become items, in the stack's order: text values together as `text/plain`
 * (what the program printed is `text/x-ansi`, so that a page can tell them apart), a picture on
 * its own.
 */
import type { Diagnostic } from "@paidia/worker";
import type { Item } from "@paidia/protocol";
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
 * The error's text and its places. Hidden lines before the document count in Uiua's places:
 * `hidden` of them are taken off, and a place inside them is left out.
 */
export function errorItems(outcome: Outcome, hidden: number): Item[] {
  const report = (outcome.report ?? "").replace(/(?<=\bat )\d+(?=:\d+)|^\d+(?= \|)/gm, (n) =>
    Number(n) > hidden ? String(Number(n) - hidden) : n,
  );
  const items: Item[] = [
    { kind: "text/x-ansi", data: { stream: "stderr", text: `${report.trimEnd()}\n` } },
  ];
  const own = outcome.diagnostics
    .filter((d) => d.range.start.line >= hidden)
    .map(
      (d): Diagnostic => ({
        ...d,
        range: {
          start: { ...d.range.start, line: d.range.start.line - hidden },
          end: { ...d.range.end, line: d.range.end.line - hidden },
        },
      }),
    );
  if (own.length > 0) items.push({ kind: DIAGNOSTICS, data: own });
  return items;
}
