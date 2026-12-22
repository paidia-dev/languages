/**
 * What the two assemblers of this package give: the problems of a text, and the
 * program made of it. nasm.ts is NASM, gnu.ts is LLVM's assembler for the GNU
 * syntax; both link with LLVM's JITLink (link.cpp).
 */
import type { Range } from "@paidia/protocol";

/** Whose syntax a package reads. */
export type Syntax = "nasm" | "gnu";

/** An error (1) or a warning (2) of the assembler, at its place in the text. */
export interface Problem {
  range: Range;
  severity: 1 | 2;
  message: string;
}

export interface Section {
  name: string;
  start: number;
  size: number;
  /** Where its bytes are in the file; missing for memory that starts as zeros. */
  at?: number;
  code?: true;
  writable?: true;
}

/** A label, its address, and whether other files may use it. */
export type Label = [name: string, address: number, global: boolean];

/** A program without errors. */
export interface Program {
  /** The executable file, for Linux. */
  file: Uint8Array<ArrayBuffer>;
  sections: Section[];
  /** In the order of their addresses. */
  labels: Label[];
  /** Whether it has a start: `_start`, or `main`. Otherwise it is a piece of code. */
  whole: boolean;
  /** The place in the text of each instruction, by its address. */
  code: Map<number, Range>;
  /** The addresses in the code where bytes begin that are no instruction: data, or bytes that align. */
  gaps?: Map<number, "data" | "align">;
}

export interface Assembled {
  problems: Problem[];
  /** Missing if a problem is an error. */
  program?: Program;
}

export interface Assembler {
  /** Assembles a text on its own: nothing of the last one stays. */
  assemble(text: string): Promise<Assembled>;
}

/** The errors, and the warnings, of one text that are shown. */
export const MAX_PROBLEMS = 300;

/** The last line where there are too many. */
export const MORE = "There are more problems than these, and only the first are shown";

/** Collects the problems of a text: each once, and not too many. */
export class Problems {
  readonly list: Problem[] = [];
  readonly #seen = new Set<string>();
  readonly #counts = { 1: 0, 2: 0 };

  add(severity: 1 | 2, range: Range, message: string): void {
    const key = `${range.start.line}:${range.start.character} ${message}`;
    if (this.#seen.has(key) || this.#counts[severity] > MAX_PROBLEMS) return;
    this.#seen.add(key);
    const last = ++this.#counts[severity] > MAX_PROBLEMS;
    this.list.push({ range, severity, message: last ? MORE : message });
  }

  get failed(): boolean {
    return this.#counts[1] > 0;
  }
}
