/** The parts of a picture that lead to their places in the text (the framework's docs/protocol.md, "Areas of a picture"). */
import { MAX_AREAS, type PictureArea } from "@paidia/protocol";

/** Those that have a place in the text, as many as an item takes. */
export const areasOf = (parts: PictureArea[]): PictureArea[] =>
  parts
    .filter(({ ranges }) => ranges.length > 0)
    .slice(0, MAX_AREAS)
    .map(({ box, ranges, label }) => ({ box, ranges: ranges.slice(0, MAX_AREAS), label }));
