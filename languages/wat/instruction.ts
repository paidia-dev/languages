import type { Instruction } from "./spec-index.ts";

/** An instruction as the package ships it (`instructions.json`). */
export interface Entry extends Instruction {
  /** One line on what it does, in Markdown. */
  summary: string;
}
