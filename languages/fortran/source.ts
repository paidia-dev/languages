/** The reader's text as Flang reads it: the names of its pieces (../cc/source.ts). */
import type { ProduceContext } from "@paidia/worker";
import { type Names, Source } from "../cc/source.ts";

/** What Flang calls the reader's code. */
export const MAIN = "main.f90";
const NAMES: Names = { main: MAIN, hidden: "hidden lines" };

/** A whole document. */
export const sourceOf = (text: string) => new Source(NAMES, text);

/** The document of an output, which may start with hidden lines. */
export const producedOf = ({ document: { text, firstLine } }: ProduceContext) =>
  new Source(NAMES, text, firstLine);
