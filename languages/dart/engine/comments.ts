/**
 * A Dart text without the comments that no one reads: the lines of `//`, but for those at its top,
 * the notice of its authors, and those of `///`, which the editor shows. Each leaves its line empty.
 */
export function uncommented(text: string): string {
  const top = /^(?:\/\/.*\n)*/.exec(text)?.[0].length ?? 0;
  return text.slice(0, top) + text.slice(top).replace(/^[ \t]*\/\/(?!\/).*$/gm, "");
}
