/**
 * What the editor knows of a signature: its constants with their places and their declarations as
 * Twelf prints them, from the outline that `outline` of sml/paidia.sml writes.
 */
import type { Position } from "@paidia/worker";
import { code, places } from "./messages.ts";

export interface Constant {
  /** Its name, qualified in a structure: `list.nil`. */
  name: string;
  /** Its declaration as Twelf prints it, with the types it reconstructed. */
  declaration: string;
  /** Where the text names it to declare it, if the text does. */
  start?: Position;
}

/** Reads a text's outline, entry by entry: the place of the type in bytes, the name, the declaration. */
export function outline(document: string) {
  // Once for the text, which may have thousands of constants.
  const { offset } = places(document);
  const lines = code(document).split("\n");
  return (entry: string): Constant | undefined => {
    const [region, name, declaration] = entry.split("\x1f");
    if (region === undefined || !name || declaration === undefined) return undefined;
    const type = Number(region.split(" ")[0]);
    const found: Constant = { name, declaration: declaration.trim() };
    if (type < 0) return found;
    // Twelf keeps the place of the type; the name stands before it, on that line or one above.
    const { line, character } = offset(type);
    const last = name.split(".").at(-1) ?? name;
    for (let row = line; row >= Math.max(0, line - 5); row--) {
      const text = (lines[row] ?? "").slice(0, row === line ? character : undefined);
      const at = word(text, last);
      if (at !== undefined) return { ...found, start: { line: row, character: at } };
    }
    return found;
  };
}

/** What an identifier may hold: anything but spaces, brackets, `:`, `.`, `%` and `"`. */
const NAME = /[^\s:.()[\]{}%"]+/g;

/** Where the last use of a name begins in a line. */
function word(text: string, name: string): number | undefined {
  return [...text.matchAll(NAME)].findLast(([found]) => found === name)?.index;
}

/** The name at a place, with the structures before it, and its range. */
export function nameAt(line: string, character: number) {
  for (const found of line.matchAll(/[^\s:.()[\]{}%"]+(?:\.[^\s:.()[\]{}%"]+)*/g))
    if (found.index <= character && character <= found.index + found[0].length)
      return { name: found[0], start: found.index, end: found.index + found[0].length };
  return undefined;
}

/** What a name means at a place: the last constant of that name declared there or before. */
export function meaning(
  constants: readonly Constant[],
  name: string,
  at: Position,
): Constant | undefined {
  const same = constants.filter((c) => c.name === name);
  return (
    same.findLast(
      ({ start }) =>
        !start ||
        start.line < at.line ||
        (start.line === at.line && start.character <= at.character),
    ) ?? same[0]
  );
}
