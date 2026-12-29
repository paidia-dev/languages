/** What alphaTab reads in a text: the score, and where in the text each of its beats is written. */
import type { Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { importer, type model, Settings } from "@coderline/alphatab";

export interface Reading {
  score: model.Score;
  /** Where a beat is written. A beat that fills up a short bar is written nowhere. */
  placeOf(beat: model.Beat): Range | undefined;
}

interface Place {
  line: number;
  col: number;
}

/** alphaTab counts lines and columns from 1. At the end of a text it may have an end before the start. */
function rangeOf(start: Place, end: Place = start): Range {
  const at = ({ line, col }: Place) => ({ line: line - 1, character: col - 1 });
  const back = end.line < start.line || (end.line === start.line && end.col < start.col);
  return { start: at(start), end: at(back ? start : end) };
}

/** The score of a text, or what is wrong with it: of a text with an error alphaTab makes no score. */
export function read(text: string): Reading | Diagnostic[] {
  const tex = new importer.AlphaTexImporter();
  tex.recordSourceNodes = true;
  tex.initFromString(text, new Settings());
  try {
    const score = tex.readScore();
    return {
      score,
      placeOf(beat) {
        const node = tex.state.beatNodes?.get(beat);
        return node?.start && rangeOf(node.start, node.end);
      },
    };
  } catch (error) {
    // The faults are in what is thrown, or in its cause.
    const { message, cause } = error as Error;
    const told = [error, cause].find((e) => e instanceof importer.AlphaTexErrorWithDiagnostics);
    const found = [...(told?.iterateDiagnostics() ?? [])];
    const start = { line: 1, col: 1 };
    if (found.length === 0) return [{ range: rangeOf(start), severity: 1, message }];
    return found.map((fault) => ({
      range: rangeOf(fault.start ?? start, fault.end),
      // A hint, a warning, an error.
      severity: ([4, 2, 1] as const)[fault.severity] ?? 1,
      code: `AT${String(fault.code).padStart(3, "0")}`,
      source: "alphaTab",
      message: fault.message,
    }));
  }
}
