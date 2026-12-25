/**
 * Writes `oxcaml.tmLanguage.json`: the OCaml grammar (../ocaml, Apache-2.0) with
 * OxCaml's additions as an injection grammar, so that the OCaml rules stay
 * untouched and one file serves both.
 *
 *   node languages/oxcaml/grammar.ts            rewrite the file
 *   node languages/oxcaml/grammar.ts --check    fail if the file is out of date
 *
 * What it adds:
 * - the keywords of modes: `local_`, `global_`, `exclave_`, `stack_`, `once_`,
 *   `unique_` (and they no longer read as identifiers);
 * - mode annotations, `@ local`, `@@ portable`, `@ local once`, and the
 *   modalities after `mod`;
 * - unboxed types (`float#`, `int32#`), literals (`#1.0`, `#1L`, `#'a'`),
 *   tuples and records (`#(`, `#{`);
 * - kinds after a colon (`: value mod portable`, `: float64`, `kind_of_`).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const here = import.meta.dirname;
const target = join(here, "oxcaml.tmLanguage.json");

/** Keywords that are one word, ending in an underscore. */
const KEYWORDS = ["local_", "global_", "exclave_", "stack_", "once_", "unique_"];
const KIND_KEYWORDS = ["kind_of_", "kind_abbrev_"];

/** Mode and modality names (after `@`, `@@` and `mod`). */
const MODES = [
  "local",
  "global",
  "unique",
  "aliased",
  "once",
  "many",
  "portable",
  "nonportable",
  "contended",
  "uncontended",
  "shared",
  "immutable",
  "read",
  "read_write",
  "stateless",
  "observing",
  "forkable",
  "unforkable",
  "yielding",
  "unyielding",
  "external_",
  "external64",
  "non_float",
  "separable",
  "non_null",
  "maybe_null",
];

/** Layouts, which follow a colon in a kind annotation. */
const LAYOUTS = [
  "value",
  "any",
  "word",
  "void",
  "immediate",
  "immediate64",
  "float64",
  "float32",
  "bits8",
  "bits16",
  "bits32",
  "bits64",
  "vec128",
  "vec256",
  "vec512",
  "non_pointer",
  "non_pointer64",
  "value_or_null",
];

/** Types that have an unboxed counterpart: `float#`. */
const UNBOXED = ["float", "float32", "int", "int8", "int16", "int32", "int64", "nativeint", "char"];

const alt = (names: readonly string[]) => `(?:${names.join("|")})`;
/** A name's end: not followed by an identifier character. */
const END = "(?![\\w'])";
/** OCaml's operator characters, as the grammar writes them. */
const OP = "[-!#-\\&*+./:<-@^|~]";
const notAfterOperator = `(?<!${OP})`;
const notBeforeOperator = `(?!${OP})`;

const modeList = `(?:${alt(MODES)}${END}\\s*)+`;

const repository = {
  oxcamlKeyword: {
    match: `(?<![\\w'])${alt(KEYWORDS)}${END}`,
    name: "keyword.control",
  },
  oxcamlKindKeyword: {
    match: `(?<![\\w'])${alt(KIND_KEYWORDS)}${END}`,
    name: "keyword",
  },
  oxcamlMode: {
    match: `${notAfterOperator}(@@?)${notBeforeOperator}(\\s*)(${modeList})`,
    captures: {
      "1": { name: "keyword" },
      "3": { name: "keyword.control" },
    },
  },
  oxcamlModality: {
    match: `(?<![\\w'])(mod)(\\s+)(${modeList})`,
    captures: {
      "1": { name: "keyword" },
      "3": { name: "keyword.control" },
    },
  },
  oxcamlKind: {
    match: `${notAfterOperator}(:)${notBeforeOperator}(\\s*)(${alt(LAYOUTS)})${END}`,
    captures: {
      "1": { name: "keyword" },
      "3": { name: "support.type" },
    },
  },
  oxcamlUnboxedType: {
    match: `(?<![\\w'])${alt(UNBOXED)}#${END}`,
    name: "support.type",
  },
  oxcamlUnboxedLiteral: {
    match: `${notAfterOperator}#-?(?:0[xXoObB][\\da-fA-F_]+|\\d[\\d_]*(?:\\.[\\d_]*)?(?:[eE][-+]?\\d[\\d_]*)?)[a-zA-Z]?${END}`,
    name: "constant.numeric",
  },
  oxcamlUnboxedCharacter: {
    match: `${notAfterOperator}#'(?:[^'\\\\]|\\\\[^']+)'`,
    name: "constant.character",
  },
  oxcamlUnboxedDelimiter: {
    match: `${notAfterOperator}#(?=[({])`,
    name: "punctuation.definition.tag",
  },
};

/** What an injection includes, in order: the more specific first. */
const INJECTED = [
  "oxcamlKeyword",
  "oxcamlKindKeyword",
  "oxcamlMode",
  "oxcamlModality",
  "oxcamlKind",
  "oxcamlUnboxedType",
  "oxcamlUnboxedLiteral",
  "oxcamlUnboxedCharacter",
  "oxcamlUnboxedDelimiter",
];

export async function generate(): Promise<unknown> {
  const text = await readFile(join(here, "..", "ocaml", "ocaml.tmLanguage.json"), "utf8");
  // The words an identifier may not be: the grammar spells them out in one
  // lookahead, repeated wherever it matches a name.
  const reserved = "|virtual|when|while|with)";
  if (!text.includes(reserved)) throw new Error("the OCaml grammar's keyword list moved");
  const grammar = JSON.parse(
    text.replaceAll(
      reserved,
      `|virtual|when|while|with|${[...KEYWORDS, ...KIND_KEYWORDS].join("|")})`,
    ),
  ) as Record<string, unknown> & { repository: Record<string, unknown> };
  return {
    ...grammar,
    displayName: "OxCaml",
    name: "oxcaml",
    scopeName: "source.oxcaml",
    // `.mli` too: a signature uses the same extensions.
    fileTypes: [".ml", ".mli"],
    injections: {
      "L:source.oxcaml -comment -string": {
        patterns: INJECTED.map((include) => ({ include: `#${include}` })),
      },
    },
    repository: { ...grammar.repository, ...repository },
  };
}

if (import.meta.main) {
  const json = `${JSON.stringify(await generate(), null, 2)}\n`;
  if (process.argv.includes("--check")) {
    const current = JSON.stringify(JSON.parse(await readFile(target, "utf8")));
    if (current !== JSON.stringify(JSON.parse(json))) {
      console.error("oxcaml.tmLanguage.json is out of date: node languages/oxcaml/grammar.ts");
      process.exit(1);
    }
  } else {
    await writeFile(target, json);
  }
}
