/**
 * The words of the built Gforth, asked of itself: `WORDS` lists them. What a
 * word does is this package's text for the standard's common words (words.ts),
 * and what Gforth's source says for the others (docs.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { forthDocs, primitiveDocs } from "./docs.ts";
import { type Gforth, interpret } from "./engine.ts";
import type { Word, Words } from "./word.ts";
import { WORDS } from "./words.ts";

const STANDARD = "https://forth-standard.org/standard/";

/** The words of `gforth`, whose source is the directory `source`. */
export function readWords(gforth: Gforth, source: string): Words {
  let printed = "";
  const { failure } = interpret(gforth, "words root words", "", (_, text) => {
    printed += text;
  });
  if (failure) throw new Error(`Gforth: ${failure.message}`);
  const names = new Map(
    printed
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => [name.toUpperCase(), name]),
  );
  if (names.size < 3000) throw new Error(`Gforth has only ${names.size} words`);
  const lacks = WORDS.map(([name]) => name).filter((name) => !names.has(name));
  if (lacks.length > 0) throw new Error(`words.ts has words Gforth lacks: ${lacks.join(" ")}`);

  const words = new Map<string, Word>(
    WORDS.map(([name, effect, summary, page]) => [
      name,
      { name, effect, summary, url: STANDARD + page },
    ]),
  );
  const files = ["kernel", "."].flatMap((directory) =>
    readdirSync(join(source, directory))
      .filter((file) => file.endsWith(".fs"))
      .sort()
      .map((file) => join(source, directory, file)),
  );
  const documented = [
    ...primitiveDocs(readFileSync(join(source, "prim"), "utf8")),
    ...files.flatMap((file) => forthDocs(readFileSync(file, "utf8"))),
  ];
  for (const word of documented) {
    const key = word.name.toUpperCase();
    if (names.has(key) && !words.has(key)) words.set(key, word);
  }
  return {
    words: [...words.values()],
    others: [...names].filter(([key]) => !words.has(key)).map(([, name]) => name),
  };
}
