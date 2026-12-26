/**
 * The files beside the code (the framework's D179, docs/plan.md L91), for the workers of the languages
 * that read them: what is wrong in one is said in the document, as the page has no other place for it.
 */
import { positionAt } from "@paidia/protocol";
import type { Diagnostic, TextDocument } from "@paidia/worker";

/** An error in a file: its line, from 1, if it has one. */
export interface Mistake {
  line?: number | undefined;
  message: string;
}

/** As many errors of a file are told in full. */
const MOST = 5;

/**
 * The errors of the file `name` as one diagnostic of the document: where the reader's code names the
 * file, or at its first line if it does not. `naming` finds the place: its first group if it has one. What
 * `noCode` finds (comments, texts) names nothing.
 */
export function inFile(
  { text, firstLine, codeStart, codeEnd }: TextDocument,
  name: string,
  naming: RegExp,
  mistakes: readonly Mistake[],
  source: string,
  noCode?: RegExp,
): Diagnostic {
  const whole = text.slice(codeStart, codeEnd);
  const code = noCode ? whole.replace(noCode, (none) => none.replace(/[^\r\n]/g, " ")) : whole;
  const found = new RegExp(naming, `${naming.flags}d`).exec(code);
  const [start, end] = found?.indices?.[1] ?? found?.indices?.[0] ?? [];
  // One mistake may be told more than once for a line.
  const all = new Set(
    mistakes.map(
      ({ line, message }) => `${name}${line === undefined ? "" : `:${line}`}: ${message}`,
    ),
  );
  const lines = [...all].slice(0, MOST);
  const more = all.size - lines.length;
  if (more > 0) lines.push(`${name}: ${more} more`);
  return {
    range:
      start === undefined || end === undefined
        ? {
            start: { line: firstLine, character: 0 },
            end: { line: firstLine, character: (whole.split(/\r\n|\r|\n/, 1)[0] ?? "").length },
          }
        : { start: positionAt(text, codeStart + start), end: positionAt(text, codeStart + end) },
    severity: 1,
    source,
    message: lines.join("\n"),
  };
}

/** The path in the page's address of a file beside the document: each part of its name encoded. */
const encoded = (name: string) => name.split("/").map(encodeURIComponent).join("/");

/**
 * The file beside the document that the language has at `path`, with the page's address of it (the
 * framework's D179); undefined for any other file. `own` is the document's path there.
 */
export function fileAt(
  { uri, files }: Pick<TextDocument, "uri" | "files">,
  own: string,
  path: string,
): { uri: string; text: string } | undefined {
  const directory = own.slice(0, own.lastIndexOf("/") + 1);
  const file = files.find(({ name }) => directory + name === path);
  return file && { uri: uri.replace(/[^/]*$/, () => encoded(file.name)), text: file.text };
}

/** The files without the one that has the document's own name, `main`: the code is in its place (L91). */
export const others = (files: TextDocument["files"], main: string): TextDocument["files"] =>
  files.filter(({ name }) => name !== main);

/** A text as a part of a regular expression. */
export const escaped = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
