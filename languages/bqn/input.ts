/**
 * Typing BQN's glyphs, as its community does: `\` and a key (`\r` gives `↑`), by the key map of
 * BQN's own project (reference.json). `\` means nothing in BQN outside a string, a character or a
 * comment, so each one there is the prefix.
 */
import type { CompletionItem, Position } from "@paidia/worker";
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

/**
 * The glyphs offered after a `\` before the cursor: by key, then by the names of what they do.
 * `before` is the line up to the cursor.
 */
export function glyphCompletion(
  before: string,
  position: Position,
  { keys, glyphs }: Reference,
): CompletionItem[] | undefined {
  const at = before.lastIndexOf("\\");
  const typed = before.slice(at + 1);
  if (at < 0 || !(typed.length <= 1 || /^[A-Za-z]+$/.test(typed))) return undefined;
  // In a string, a character or a comment a `\` is itself.
  if (tokens(before).find((t) => t.start <= at && at < t.start + t.text.length)?.type !== "glyph")
    return undefined;
  const range = { start: { line: position.line, character: at }, end: position };
  const item = (label: string, glyph: string, detail: string): CompletionItem => ({
    label,
    kind: 24,
    detail,
    documentation: { kind: "markdown", value: glyphs[glyph]?.help ?? "" },
    textEdit: { range, newText: glyph },
  });
  const names = (glyph: string) => (glyphs[glyph]?.names ?? []).join(", ");
  const byKey = Object.entries(keys)
    .filter(([key]) => typed === "" || typed === key)
    .map(([key, glyph]) => item(`${key} ${glyph}`, glyph, names(glyph)));
  if (/^[^A-Za-z]$/.test(typed)) return byKey;
  const byName = Object.entries(glyphs).flatMap(([glyph, { names }]) =>
    names.map((name) => item(`${name} ${glyph}`, glyph, "")),
  );
  return [...byKey, ...byName];
}
