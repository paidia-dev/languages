/**
 * BQN's glyphs in a program that has the keys for them, as its community writes them: `\` and a key (`\r` for
 * `↑`), by the key map of BQN's own project (reference.json). `\` means nothing in BQN outside a string, a
 * character or a comment, so each one there is the prefix. What the reader types becomes a glyph in the editor
 * itself, by the table that reference.ts writes.
 */
import type { Reference } from "./help.ts";
import { tokens } from "./tokens.ts";

/** The text with a glyph for each `\` and key. */
export function toGlyphs(text: string, keys: Reference["keys"]): string {
  // The key of `\"` or `\#` would start a string or a comment, so a text is read piece by piece.
  let done = "";
  let rest = text;
  for (;;) {
    const list = tokens(rest);
    const at = list.findIndex((t, i) => t.type === "glyph" && t.text === "\\" && glyph(list, i));
    if (at < 0) return done + rest;
    const { start } = list[at] as { start: number };
    done += rest.slice(0, start) + (keys[rest[start + 1] ?? ""] ?? "");
    rest = rest.slice(start + 2);
  }
  function glyph(list: { start: number }[], i: number) {
    return keys[rest[(list[i]?.start ?? 0) + 1] ?? ""] !== undefined;
  }
}
