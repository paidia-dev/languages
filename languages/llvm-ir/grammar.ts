/**
 * Writes the TextMate grammar of LLVM IR, run by modules/languages/llvm-ir.nix:
 *
 *   node languages/llvm-ir/grammar.ts <LLLexer.cpp> <reference.json> <out.json>
 *
 * The words are those of LLVM's own reader (llvm/lib/AsmParser/LLLexer.cpp) and the attributes of
 * its language reference (./reference.ts), so they are always those of the package's LLVM. The
 * grammars that exist do not know `ptr`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The words the lexer reads with one of its macros: `KEYWORD(define);`. */
const words = (lexer: string, macro: string) =>
  [...lexer.matchAll(new RegExp(String.raw`(?<!#define )\b${macro}\("?(\w+)`, "g"))].map(
    ([, word = ""]) => word,
  );

/** What a module index has, and nothing a reader writes: `hotness`, `calls`. */
const INDEX = /Summary index keywords[\s\S]*?(?=#undef KEYWORD)/;
/** Read as words of their own everywhere, they are names in most places. */
const CONSTANTS = ["true", "false", "null", "none", "undef", "poison", "zeroinitializer"];

export function grammar(lexer: string, attributes: string[]) {
  const reader = lexer.replace(INDEX, "");
  const instructions = [...words(reader, "INSTKEYWORD"), "br", "to", "unwind", "catch", "filter"];
  const types = words(reader, "TYPEKEYWORD");
  const others = [...words(reader, "KEYWORD"), ...attributes].filter(
    (word) => ![...instructions, ...types, ...CONSTANTS, "x", "c"].includes(word),
  );
  const any = (names: string[]) =>
    `(?<![-\\w$.%@!#])(?:${[...new Set(names)].sort().join("|")})(?![-\\w$.])`;
  const name = `(?:"[^"]*"|[-\\w$.]+)`;
  return {
    name: "llvm-ir",
    scopeName: "source.llvm",
    patterns: [
      { name: "comment.line.semicolon.llvm", match: ";.*$" },
      {
        // The name a definition gives, and a call's.
        match: `(@${name})(?=\\s*\\()`,
        captures: { 1: { name: "entity.name.function.llvm" } },
      },
      { name: "variable.other.global.llvm", match: `@${name}` },
      { name: "entity.name.type.llvm", match: `%${name}(?=\\s*=\\s*type\\b)` },
      { name: "variable.other.llvm", match: `%${name}` },
      { name: "variable.other.metadata.llvm", match: "[!#][-\\w$.]+" },
      {
        match: `^\\s*(${name}:)(?!:)`,
        captures: { 1: { name: "entity.name.label.llvm" } },
      },
      {
        name: "string.quoted.double.llvm",
        begin: `(?<![-\\w$.])c?"`,
        end: '"',
        patterns: [
          { name: "constant.character.escape.llvm", match: "\\\\(?:[0-9A-Fa-f]{2}|\\\\)" },
        ],
      },
      {
        name: "constant.numeric.llvm",
        match:
          "(?<![-\\w$.])(?:0x[KLMHR]?[0-9A-Fa-f]+|[-+]?\\d+(?:\\.\\d*(?:[eE][-+]?\\d+)?)?)(?![-\\w$.])",
      },
      { name: "constant.language.llvm", match: any(CONSTANTS) },
      { name: "storage.type.llvm", match: any([...types, "i\\d+"]) },
      { name: "keyword.control.llvm", match: any(instructions) },
      { name: "storage.modifier.llvm", match: any(others) },
    ],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [lexer, reference, out] = process.argv.slice(2);
  if (!lexer || !reference || !out)
    throw new Error("usage: grammar.ts <LLLexer.cpp> <reference.json> <out.json>");
  const known = JSON.parse(readFileSync(reference, "utf8")) as { words: Record<string, string> };
  const written = grammar(readFileSync(lexer, "utf8"), Object.keys(known.words));
  writeFileSync(out, `${JSON.stringify(written)}\n`);
}
