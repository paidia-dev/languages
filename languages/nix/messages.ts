/**
 * What Nix says of an evaluation, for the reader and the editor: line numbers from the reader's own
 * first line, and marks at the places of errors and warnings.
 */
import type { Item, Range } from "@paidia/protocol";

/** Where the document and the files beside it are. An evaluation runs there. */
export const DIRECTORY = "/page";
/** The document. */
export const PROGRAM = `${DIRECTORY}/main.nix`;

/** A place in a file; lines and columns from 1, columns in bytes. */
export interface Place {
  path: string;
  line: number;
  column: number;
}

/** What evaluator/main.cc reports beside the text. */
export type Report =
  /** `at`: its own place, then those of its trace, the innermost first. */
  | { type: "error" | "warning"; message: string; at: Place[] }
  /** A value in another form, as JSON text, or why it has none. */
  | { type: "json" | "derivations"; text?: string; error?: string };

// Nix's colours, which stand between its words.
const STYLE = String.raw`(?:\x1b\[[\d;]*m)*`;
const PLACE = new RegExp(`(${PROGRAM.replaceAll(".", "\\.")}):(\\d+)(?=:\\d)`, "g");
const HAS_PLACE = new RegExp(PLACE.source);
const CODE_LINE = new RegExp(`^(${STYLE}\\s*${STYLE}\\s*)(\\d+)(${STYLE}\\|)`);
const POINTER = new RegExp(`^${STYLE}\\s*${STYLE}\\|`);

/**
 * `text` with its places in the document counted from the reader's first line: `firstLine` lines
 * before it are hidden from them, and a place there says so. After a place, Nix prints the lines
 * around it with their numbers, and the place's own is followed by one that points at the column.
 */
export function countLines(text: string, firstLine: number): string {
  if (firstLine === 0) return text;
  // Whether the lines after a place go on, and whether the last of them is hidden.
  let around = false;
  let hidden = false;
  return text
    .split("\n")
    .flatMap((line) => {
      if (HAS_PLACE.test(line)) {
        around = true;
        return line.replace(PLACE, (_, path: string, n: string) =>
          Number(n) > firstLine ? `${path}:${Number(n) - firstLine}` : `${path}:hidden line ${n}`,
        );
      }
      if (!around) return line;
      const [all, before = "", number = "", after = ""] = CODE_LINE.exec(line) ?? [];
      if (all === undefined) {
        around = POINTER.test(line);
        return around && hidden ? [] : line;
      }
      hidden = Number(number) <= firstLine;
      if (hidden) return [];
      const own = String(Number(number) - firstLine).padStart(number.length);
      return `${before}${own}${after}${line.slice(all.length)}`;
    })
    .join("\n");
}

/** The word at a place of `source`, as the editor counts. */
function wordAt(source: string, { line, column }: Place): Range {
  const lines = source.split("\n");
  const row = Math.min(line, lines.length) - 1;
  const text = lines[row] ?? "";
  const before = new TextEncoder().encode(text).subarray(0, column - 1);
  const start = new TextDecoder().decode(before).length;
  const [word = ""] = /^(?:[\w'-]+|\S)/.exec(text.slice(start)) ?? [];
  return {
    start: { line: row, character: start },
    end: { line: row, character: start + word.length },
  };
}

/** Marks an error or a warning at its innermost place in the document, if it has one there. */
export function marks(reports: Report[], source: string): Item[] {
  const data = reports.flatMap((report) => {
    if (report.type !== "error" && report.type !== "warning") return [];
    const place = report.at.find(({ path }) => path === PROGRAM);
    if (!place) return [];
    const severity = report.type === "error" ? 1 : 2;
    return [{ range: wordAt(source, place), severity, source: "nix", message: report.message }];
  });
  return data.length > 0 ? [{ kind: "application/vnd.playground.diagnostics+json", data }] : [];
}
