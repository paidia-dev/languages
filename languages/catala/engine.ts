/**
 * Catala in a worker: upstream's interpreter for the web and its language server, one script of
 * js_of_ocaml's (modules/languages/_catala/engine.nix).
 */
import type { Range } from "@paidia/protocol";
import { loadOcaml } from "../ocaml-script.ts";

export interface Catala {
  /** Runs every scope marked `#[test]`: `output` is a line of JSON for each, a list with its trace. */
  interpret(options: { files: Record<string, string> }): {
    success: boolean;
    output: string;
    diagnostics: Said[];
  };
  languageServer: {
    /** Starts the server, whose messages go to `send`, each with its header. */
    start(send: (message: string) => void): void;
    /** Gives it a message with its header. What it answers is sent before this returns. */
    give(message: string): void;
    write(file: string, text: string): void;
    read(file: string): string | null;
  };
}

/** What the compiler says of the document. Its lines and columns count from 1. The message has places too. */
export interface Said {
  level: "error" | "warning";
  message: string;
  positions: { startLine: number; startColumn: number; endLine: number; endColumn: number }[];
}

/** Another place that a message is about. */
interface Place {
  file: string;
  range: Range;
  /** What the compiler says of it, or its line of the text. */
  words: string;
}

/** A message without the lines that places.patch adds, and what they say: the places beside its own. */
export function parts(
  said: string,
  own: Range,
  text: string,
): { message: string; places: Place[] } {
  const key = ({ start, end }: Range) =>
    `${start.line} ${start.character} ${end.line} ${end.character}`;
  const all = said.split("\n");
  const lines = text.split("\n");
  const places = all.flatMap((line) => {
    if (!line.startsWith("\t")) return [];
    const [a = 0, b = 0, c = 0, d = 0] = line
      .slice(1)
      .split("\t", 4)
      .map((n) => Number(n) - 1);
    const [file = "", words = ""] = line.split("\t").slice(5);
    const range = { start: { line: a, character: b }, end: { line: c, character: d } };
    if (key(range) === key(own)) return [];
    return [{ file, range, words: words.replace(/:$/, "") || (lines[a]?.trim() ?? "") }];
  });
  return { message: all.filter((line) => !line.startsWith("\t")).join("\n"), places };
}

/** The name of the document for the compiler, which takes the language from its end. */
export const MAIN = "main.catala_en";

export async function catala(): Promise<Catala> {
  await loadOcaml("catala_playground.bc.js", Promise.resolve());
  return globalThis as unknown as Catala;
}
