/**
 * Places of tools that count the characters of a line (code points), as those written in Rust or OCaml may: LSP
 * counts UTF-16 units, two for an emoji. Both count from 0.
 */
import type { Position } from "@paidia/protocol";

export class Columns {
  readonly #lines: string[];

  constructor(text: string) {
    this.#lines = text.split("\n");
  }

  /** The tool's place of one of LSP's. */
  toCharacters({ line, character }: Position): Position {
    return { line, character: [...(this.#lines[line] ?? "").slice(0, character)].length };
  }

  /** LSP's place of one of the tool's. */
  toUnits({ line, character }: Position): Position {
    const before = [...(this.#lines[line] ?? "")].slice(0, character);
    return { line, character: before.join("").length };
  }
}
